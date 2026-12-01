//! A MongoDB export's file text (export_sources): a JSON array or NDJSON
//! (relaxed or canonical Extended JSON) or CSV of dotted field paths, byte
//! for byte as the page used to write them. Documents arrive as canonical
//! Extended JSON, as the engine's export stream reads them.

use serde::Deserialize;
use serde_json::{Map, Value};

#[derive(Deserialize, Default, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "snake_case")]
pub(crate) enum DocFormat {
    #[default]
    Json,
    Ndjson,
    Csv,
}

#[derive(Deserialize)]
#[serde(default)]
pub(crate) struct DocFile {
    pub(crate) format: DocFormat,
    /// JSON and NDJSON: numbers and recent dates as plain JSON (as Compass
    /// shows them); false keeps the canonical text as the server read it.
    pub(crate) relaxed: bool,
    /// CSV: the columns, as dotted paths through nested documents.
    pub(crate) fields: Vec<String>,
}

impl Default for DocFile {
    fn default() -> Self {
        DocFile {
            format: DocFormat::Json,
            relaxed: true,
            fields: Vec::new(),
        }
    }
}

pub(crate) struct DocWriter {
    format: DocFormat,
    relaxed: bool,
    fields: Vec<Vec<String>>,
    header: String,
    first: bool,
}

impl DocWriter {
    pub(crate) fn new(file: &DocFile) -> Self {
        let header = file
            .fields
            .iter()
            .map(|f| csv_field(Some(f)))
            .collect::<Vec<_>>()
            .join(",");
        DocWriter {
            format: file.format,
            relaxed: file.relaxed,
            fields: file
                .fields
                .iter()
                .map(|f| f.split('.').map(str::to_owned).collect())
                .collect(),
            header,
            first: true,
        }
    }

    pub(crate) fn head(&mut self, out: &mut Vec<u8>) {
        match self.format {
            DocFormat::Csv => {
                out.extend_from_slice(self.header.as_bytes());
                out.extend_from_slice(b"\r\n");
            }
            DocFormat::Ndjson => {}
            DocFormat::Json => out.push(b'['),
        }
    }

    pub(crate) fn push(&mut self, doc: &Value, out: &mut Vec<u8>) {
        match self.format {
            DocFormat::Csv => {
                let cells: Vec<String> = self
                    .fields
                    .iter()
                    .map(|path| csv_field(csv_text(value_at(doc, path)).as_deref()))
                    .collect();
                out.extend_from_slice(cells.join(",").as_bytes());
                out.extend_from_slice(b"\r\n");
            }
            DocFormat::Ndjson => {
                self.json(doc, out);
                out.push(b'\n');
            }
            DocFormat::Json => {
                out.extend_from_slice(if self.first { b"\n  " } else { b",\n  " });
                self.first = false;
                self.json(doc, out);
            }
        }
    }

    pub(crate) fn tail(&mut self, out: &mut Vec<u8>) {
        if self.format == DocFormat::Json {
            out.extend_from_slice(if self.first { b"]\n" } else { b"\n]\n" });
        }
    }

    fn json(&self, doc: &Value, out: &mut Vec<u8>) {
        let text = if self.relaxed {
            relaxed_text(doc)
        } else {
            doc.to_string()
        };
        out.extend_from_slice(text.as_bytes());
    }
}

// ---- Extended JSON wrappers ----

/// The only field of a wrapper object such as `{"$oid": …}`.
fn wrapper(map: &Map<String, Value>) -> Option<(&str, &Value)> {
    let mut entries = map.iter();
    match (entries.next(), entries.next()) {
        (Some((key, value)), None) if key.starts_with('$') => Some((key.as_str(), value)),
        _ => None,
    }
}

fn wrapped<'a>(value: &'a Value, name: &str) -> Option<&'a Value> {
    match value {
        Value::Object(map) => wrapper(map).filter(|(key, _)| *key == name).map(|(_, v)| v),
        _ => None,
    }
}

/// Whether a value is a document (not a type wrapper such as `$oid`).
/// Wrappers are known by their exact key sets, as the page reads them.
fn is_document(value: &Value) -> bool {
    let Value::Object(map) = value else {
        return false;
    };
    let keys: Vec<&str> = map.keys().map(String::as_str).collect();
    !matches!(
        keys.as_slice(),
        ["$oid"]
            | ["$numberInt"]
            | ["$numberLong"]
            | ["$numberDouble"]
            | ["$numberDecimal"]
            | ["$date"]
            | ["$binary"]
            | ["$regularExpression"]
            | ["$timestamp"]
            | ["$code"]
            | ["$code", "$scope"]
            | ["$minKey"]
            | ["$maxKey"]
            | ["$undefined"]
            | ["$symbol"]
            | ["$dbPointer"]
    )
}

fn string_of<'a>(value: &'a Value, name: &str) -> Option<&'a str> {
    wrapped(value, name).and_then(Value::as_str)
}

/// A `$numberDouble` text as a number.
fn double_of(text: &str) -> Option<f64> {
    match text {
        "NaN" => Some(f64::NAN),
        "Infinity" => Some(f64::INFINITY),
        "-Infinity" => Some(f64::NEG_INFINITY),
        _ => text.parse().ok(),
    }
}

/// A date's milliseconds since 1970 (`{"$date": {"$numberLong": …}}`, or
/// the relaxed ISO and number forms).
fn date_ms(value: &Value) -> Option<i64> {
    match wrapped(value, "$date")? {
        inner @ Value::Object(_) => string_of(inner, "$numberLong")?.parse().ok(),
        Value::Number(n) => n.as_i64(),
        // The server writes dates canonically; other forms keep their text.
        _ => None,
    }
}

// ---- Relaxed Extended JSON ----

/// 2^53 - 1: Int64s past it stay `$numberLong` so they read back exactly.
const SAFE_INTEGER: i64 = 9_007_199_254_740_991;
/// 9999-12-31T23:59:59.999Z: later dates (and those before 1970) keep the
/// canonical form.
const LAST_ISO_MS: i64 = 253_402_300_799_999;

/// One compact line of relaxed Extended JSON for a canonical value.
fn relaxed_text(value: &Value) -> String {
    let mut out = String::new();
    write_relaxed(value, &mut out);
    out
}

fn write_relaxed(value: &Value, out: &mut String) {
    if let Some(text) = relaxed_leaf(value) {
        out.push_str(&text);
        return;
    }
    match value {
        Value::Array(items) => {
            out.push('[');
            for (i, item) in items.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                write_relaxed(item, out);
            }
            out.push(']');
        }
        Value::Object(map) if is_document(value) => {
            out.push('{');
            for (i, (key, item)) in map.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                out.push_str(&Value::from(key.as_str()).to_string());
                out.push(':');
                write_relaxed(item, out);
            }
            out.push('}');
        }
        // Every other type keeps its canonical form.
        _ => out.push_str(&value.to_string()),
    }
}

/// The relaxed text of a number or date wrapper; None for anything else.
fn relaxed_leaf(value: &Value) -> Option<String> {
    let Value::Object(map) = value else {
        return None;
    };
    let (key, inner) = wrapper(map)?;
    let text = inner.as_str();
    match key {
        "$numberInt" => text.map(str::to_owned),
        "$numberLong" => {
            let n: i64 = text?.parse().ok()?;
            (-SAFE_INTEGER..=SAFE_INTEGER)
                .contains(&n)
                .then(|| n.to_string())
        }
        "$numberDouble" => {
            let n = double_of(text?)?;
            n.is_finite().then(|| double_text(n))
        }
        "$date" => {
            let ms = date_ms(value)?;
            if !(0..=LAST_ISO_MS).contains(&ms) {
                return None;
            }
            Some(format!("{{\"$date\":\"{}\"}}", iso_text(ms)?))
        }
        _ => None,
    }
}

// ---- Numbers and dates as JavaScript writes them ----

/// A number as JavaScript's `String(n)` writes it: the shortest digits that
/// read back, plain between 1e-6 and 1e21, else with an exponent.
fn js_number(n: f64) -> String {
    if n.is_nan() {
        return "NaN".into();
    }
    if n.is_infinite() {
        return if n > 0.0 { "Infinity" } else { "-Infinity" }.into();
    }
    if n == 0.0 {
        return "0".into();
    }
    // Rust's `{:e}` gives the same shortest digits: "-1.2345e-7".
    let exp_text = format!("{:e}", n.abs());
    let (mantissa, exp) = exp_text.split_once('e').unwrap_or((&exp_text, "0"));
    let digits: String = mantissa.chars().filter(|c| *c != '.').collect();
    let k = digits.len() as i32;
    // The decimal point sits after `point` digits.
    let point = exp.parse::<i32>().unwrap_or(0) + 1;
    let body = if k <= point && point <= 21 {
        format!("{digits}{}", "0".repeat((point - k) as usize))
    } else if 0 < point && point <= 21 {
        format!(
            "{}.{}",
            &digits[..point as usize],
            &digits[point as usize..]
        )
    } else if -6 < point && point <= 0 {
        format!("0.{}{digits}", "0".repeat((-point) as usize))
    } else {
        let e = point - 1;
        let sign = if e < 0 { '-' } else { '+' };
        let lead = if k == 1 {
            digits.clone()
        } else {
            format!("{}.{}", &digits[..1], &digits[1..])
        };
        format!("{lead}e{sign}{}", e.abs())
    };
    if n < 0.0 {
        format!("-{body}")
    } else {
        body
    }
}

/// A double as Extended JSON writes it: integral values keep ".0", -0
/// keeps its sign.
fn double_text(n: f64) -> String {
    if n == 0.0 && n.is_sign_negative() {
        return "-0.0".into();
    }
    let text = js_number(n);
    if n.is_finite() && !text.contains(['.', 'e', 'E']) {
        format!("{text}.0")
    } else {
        text
    }
}

/// 8.64e15: the furthest a JavaScript date reaches either side of 1970.
const DATE_RANGE_MS: i64 = 8_640_000_000_000_000;

/// A date as JavaScript's `toISOString`: four-digit years, else a signed
/// six-digit year. None outside the range JavaScript dates cover.
fn iso_text(ms: i64) -> Option<String> {
    if !(-DATE_RANGE_MS..=DATE_RANGE_MS).contains(&ms) {
        return None;
    }
    let days = ms.div_euclid(86_400_000);
    let in_day = ms.rem_euclid(86_400_000);
    // Days since 1970 to a civil date (Howard Hinnant's days_from_civil, inverted).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    let year_text = if (0..=9999).contains(&year) {
        format!("{year:04}")
    } else {
        format!("{}{:06}", if year < 0 { '-' } else { '+' }, year.abs())
    };
    Some(format!(
        "{year_text}-{month:02}-{day:02}T{:02}:{:02}:{:02}.{:03}Z",
        in_day / 3_600_000,
        in_day / 60_000 % 60,
        in_day / 1000 % 60,
        in_day % 1000
    ))
}

// ---- CSV ----

/// The value at a dotted path, through documents only.
fn value_at<'a>(doc: &'a Value, path: &[String]) -> Option<&'a Value> {
    let mut at = doc;
    for key in path {
        if !is_document(at) {
            return None;
        }
        at = at.as_object()?.get(key)?;
    }
    Some(at)
}

/// A CSV field's text: strings as they are, numbers as digits (Decimal128
/// exactly), dates as ISO, ObjectIds as hex; arrays, documents and the other
/// types as one line of relaxed Extended JSON. None for null or missing.
fn csv_text(value: Option<&Value>) -> Option<String> {
    let value = value?;
    match value {
        Value::Null => return None,
        Value::String(s) => return Some(s.clone()),
        Value::Bool(b) => return Some(b.to_string()),
        _ => {}
    }
    if let Value::Object(map) = value {
        if let Some((key, inner)) = wrapper(map) {
            let text = inner.as_str();
            let leaf = match key {
                "$numberInt" | "$oid" | "$numberDecimal" => text.map(str::to_owned),
                "$numberLong" => text
                    .and_then(|t| t.parse::<i64>().ok())
                    .map(|n| n.to_string()),
                "$numberDouble" => text.and_then(double_of).map(js_number),
                "$date" => date_ms(value).map(|ms| iso_text(ms).unwrap_or_else(|| ms.to_string())),
                _ => None,
            };
            if leaf.is_some() {
                return leaf;
            }
        }
    }
    Some(relaxed_text(value))
}

/// A CSV field, quoted when it holds a quote, comma or line break.
fn csv_field(text: Option<&str>) -> String {
    let text = text.unwrap_or("");
    if text.contains(['"', ',', '\n', '\r']) {
        format!("\"{}\"", text.replace('"', "\"\""))
    } else {
        text.to_owned()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn write(file: DocFile, docs: &[Value]) -> String {
        let mut writer = DocWriter::new(&file);
        let mut out = Vec::new();
        writer.head(&mut out);
        for doc in docs {
            writer.push(doc, &mut out);
        }
        writer.tail(&mut out);
        String::from_utf8(out).unwrap()
    }

    fn sample() -> Vec<Value> {
        vec![
            json!({
                "_id": {"$oid": "65a1b2c3d4e5f60718293a4b"},
                "name": "Kim, \"Jay\"",
                "n": {"$numberInt": "7"},
                "big": {"$numberLong": "9007199254740993"},
                "small": {"$numberLong": "42"},
                "price": {"$numberDecimal": "12.50"},
                "ratio": {"$numberDouble": "0.1"},
                "whole": {"$numberDouble": "3.0"},
                "nan": {"$numberDouble": "NaN"},
                "at": {"$date": {"$numberLong": "1700000000123"}},
                "old": {"$date": {"$numberLong": "-1000"}},
                "addr": {"city": "Seoul", "zip": {"$numberInt": "4524"}},
                "tags": ["a", {"$numberInt": "1"}],
                "none": null
            }),
            json!({"_id": {"$numberInt": "2"}, "addr": {"city": "Busan\nPort"}}),
        ]
    }

    #[test]
    fn json_relaxed() {
        let text = write(DocFile::default(), &sample());
        assert_eq!(
            text,
            "[\n  {\"_id\":{\"$oid\":\"65a1b2c3d4e5f60718293a4b\"},\"name\":\"Kim, \\\"Jay\\\"\",\"n\":7,\
             \"big\":{\"$numberLong\":\"9007199254740993\"},\"small\":42,\"price\":{\"$numberDecimal\":\"12.50\"},\
             \"ratio\":0.1,\"whole\":3.0,\"nan\":{\"$numberDouble\":\"NaN\"},\"at\":{\"$date\":\"2023-11-14T22:13:20.123Z\"},\
             \"old\":{\"$date\":{\"$numberLong\":\"-1000\"}},\"addr\":{\"city\":\"Seoul\",\"zip\":4524},\"tags\":[\"a\",1],\"none\":null},\n  \
             {\"_id\":2,\"addr\":{\"city\":\"Busan\\nPort\"}}\n]\n"
        );
    }

    #[test]
    fn json_empty() {
        assert_eq!(write(DocFile::default(), &[]), "[]\n");
    }

    #[test]
    fn ndjson_canonical() {
        let file = DocFile {
            format: DocFormat::Ndjson,
            relaxed: false,
            fields: vec![],
        };
        let docs = [json!({"_id": {"$numberLong": "5"}, "x": {"$numberDouble": "1.0"}})];
        assert_eq!(
            write(file, &docs),
            "{\"_id\":{\"$numberLong\":\"5\"},\"x\":{\"$numberDouble\":\"1.0\"}}\n"
        );
    }

    #[test]
    fn ndjson_relaxed() {
        let file = DocFile {
            format: DocFormat::Ndjson,
            ..DocFile::default()
        };
        let docs = [
            json!({"a": {"$numberDouble": "-0.0"}, "b": {"$numberDouble": "1e+21"}, "c": {"$numberDouble": "1.5e-7"}}),
        ];
        assert_eq!(
            write(file, &docs),
            "{\"a\":-0.0,\"b\":1e+21,\"c\":1.5e-7}\n"
        );
    }

    #[test]
    fn csv() {
        let file = DocFile {
            format: DocFormat::Csv,
            relaxed: true,
            fields: [
                "_id",
                "name",
                "n",
                "big",
                "price",
                "ratio",
                "whole",
                "nan",
                "at",
                "old",
                "addr.city",
                "addr.zip",
                "tags",
                "none",
                "missing",
                "_id.x",
            ]
            .map(String::from)
            .to_vec(),
        };
        assert_eq!(
            write(file, &sample()),
            "_id,name,n,big,price,ratio,whole,nan,at,old,addr.city,addr.zip,tags,none,missing,_id.x\r\n\
             65a1b2c3d4e5f60718293a4b,\"Kim, \"\"Jay\"\"\",7,9007199254740993,12.50,0.1,3,NaN,2023-11-14T22:13:20.123Z,1969-12-31T23:59:59.000Z,Seoul,4524,\"[\"\"a\"\",1]\",,,\r\n\
             2,,,,,,,,,,\"Busan\nPort\",,,,,\r\n"
        );
    }

    #[test]
    fn js_numbers() {
        for (n, text) in [
            (1e21, "1e+21"),
            (1e20, "100000000000000000000"),
            (123.456, "123.456"),
            (0.000001, "0.000001"),
            (1e-7, "1e-7"),
            (-2.5e-10, "-2.5e-10"),
            (5e-324, "5e-324"),
        ] {
            assert_eq!(js_number(n), text);
        }
    }
}
