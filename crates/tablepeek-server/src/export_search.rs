//! An Elasticsearch/OpenSearch export's file text (export_sources): each hit
//! (`{ _index, _id, _source, … }` as the export stream yields it) written as
//! NDJSON of sources, the hits themselves, a JSON array of sources, CSV of
//! picked fields, or `_bulk` lines that import again. The page used to write
//! these files itself; the text is the same byte for byte: values are read
//! and written again the way JavaScript would (`1.50` becomes `1.5`, `\u00e9`
//! becomes `é`), keys keep their order and whole numbers past 2^53 keep all
//! their digits.

use serde::Deserialize;

#[derive(Deserialize, Default, Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum HitFormat {
    /// A `_source` a line.
    #[default]
    #[serde(rename = "ndjson")]
    Ndjson,
    /// The hits as the stream yields them, a line each.
    #[serde(rename = "ndjson-meta")]
    NdjsonMeta,
    /// An array of sources, one a line.
    #[serde(rename = "json")]
    Json,
    /// `_id` (when asked) and the picked fields, nested ones as dotted paths.
    #[serde(rename = "csv")]
    Csv,
    /// An `index` action line (`_id`, `routing`) and the source line.
    #[serde(rename = "bulk")]
    Bulk,
    /// `bulk` after `head`, the index's definition the page wrote.
    #[serde(rename = "dump")]
    Dump,
}

#[derive(Deserialize, Default)]
#[serde(default)]
pub(crate) struct HitFile {
    pub format: HitFormat,
    /// CSV: the dotted paths to write, in order.
    pub fields: Vec<String>,
    /// CSV: `_id` first.
    pub with_id: bool,
    /// Text the file starts with (the dump's `# PUT /index` lines).
    pub head: String,
}

pub(crate) struct HitWriter {
    format: HitFormat,
    fields: Vec<String>,
    with_id: bool,
    head: String,
    // JSON array: no hit written yet.
    first: bool,
}

impl HitWriter {
    pub(crate) fn new(file: &HitFile) -> Self {
        HitWriter {
            format: file.format,
            fields: file.fields.clone(),
            with_id: file.with_id,
            head: file.head.clone(),
            first: true,
        }
    }

    pub(crate) fn head(&mut self, out: &mut Vec<u8>) {
        out.extend_from_slice(self.head.as_bytes());
        match self.format {
            HitFormat::Json => out.push(b'['),
            HitFormat::Csv => {
                let mut line = String::new();
                let id = self.with_id.then_some("_id");
                for (i, name) in id
                    .into_iter()
                    .chain(self.fields.iter().map(String::as_str))
                    .enumerate()
                {
                    if i > 0 {
                        line.push(',');
                    }
                    csv_field(name, &mut line);
                }
                line.push_str("\r\n");
                out.extend_from_slice(line.as_bytes());
            }
            _ => {}
        }
    }

    pub(crate) fn push(&mut self, hit: &str, out: &mut Vec<u8>) {
        if self.format == HitFormat::NdjsonMeta {
            out.extend_from_slice(hit.as_bytes());
            out.push(b'\n');
            return;
        }
        // A hit that doesn't read as an object is written as an empty one,
        // as the page did.
        let parsed = Reader::parse(hit).unwrap_or(J::Obj(Vec::new()));
        let source = parsed.get("_source");
        let mut text = String::new();
        match self.format {
            HitFormat::NdjsonMeta => unreachable!(),
            HitFormat::Ndjson => {
                write_source(source, &mut text);
                text.push('\n');
            }
            HitFormat::Json => {
                text.push_str(if self.first { "\n  " } else { ",\n  " });
                self.first = false;
                write_source(source, &mut text);
            }
            HitFormat::Bulk | HitFormat::Dump => {
                text.push_str("{\"index\":{");
                let mut sep = "";
                if let Some(id) = parsed.get("_id") {
                    text.push_str("\"_id\":");
                    id.write(&mut text);
                    sep = ",";
                }
                if let Some(J::Str(routing)) = parsed.get("_routing") {
                    text.push_str(sep);
                    text.push_str("\"routing\":");
                    write_str(routing, &mut text);
                }
                text.push_str("}}\n");
                write_source(source, &mut text);
                text.push('\n');
            }
            HitFormat::Csv => {
                let doc = match source {
                    Some(doc @ J::Obj(_)) => Some(doc),
                    _ => None,
                };
                let mut sep = "";
                if self.with_id {
                    csv_value(parsed.get("_id"), &mut text);
                    sep = ",";
                }
                for field in &self.fields {
                    text.push_str(sep);
                    sep = ",";
                    csv_value(doc.and_then(|d| d.at_path(&utf16(field))), &mut text);
                }
                text.push_str("\r\n");
            }
        }
        out.extend_from_slice(text.as_bytes());
    }

    pub(crate) fn tail(&mut self, out: &mut Vec<u8>) {
        if self.format == HitFormat::Json {
            out.extend_from_slice(if self.first { b"]\n" } else { b"\n]\n" });
        }
    }
}

/// `_source` on one line; missing or null is `{}`.
fn write_source(source: Option<&J>, out: &mut String) {
    match source {
        None | Some(J::Null) => out.push_str("{}"),
        Some(v) => v.write(out),
    }
}

/// A CSV cell: strings as they are, numbers and booleans as written, arrays
/// and objects as one line of JSON, nothing for null or missing.
fn csv_value(v: Option<&J>, out: &mut String) {
    match v {
        None | Some(J::Null) => {}
        Some(J::Str(units)) => csv_field(&String::from_utf16_lossy(units), out),
        Some(J::Bool(b)) => out.push_str(if *b { "true" } else { "false" }),
        Some(J::Num(n)) => out.push_str(n),
        Some(other) => {
            let mut json = String::new();
            other.write(&mut json);
            csv_field(&json, out);
        }
    }
}

/// Quoted, quotes doubled, when it holds a quote, comma or line break.
fn csv_field(text: &str, out: &mut String) {
    if text.contains(['"', ',', '\n', '\r']) {
        out.push('"');
        out.push_str(&text.replace('"', "\"\""));
        out.push('"');
    } else {
        out.push_str(text);
    }
}

fn utf16(s: &str) -> Vec<u16> {
    s.encode_utf16().collect()
}

/// A JSON value as JavaScript holds it: strings as UTF-16 (lone surrogates
/// included), numbers already in JavaScript's text for them.
#[derive(Debug)]
enum J {
    Null,
    Bool(bool),
    Num(String),
    Str(Vec<u16>),
    Arr(Vec<J>),
    Obj(Vec<(Vec<u16>, J)>),
}

impl J {
    fn get(&self, key: &str) -> Option<&J> {
        let key = utf16(key);
        match self {
            J::Obj(entries) => entries.iter().find(|(k, _)| *k == key).map(|(_, v)| v),
            _ => None,
        }
    }

    fn get_units(&self, key: &[u16]) -> Option<&J> {
        match self {
            J::Obj(entries) => entries.iter().find(|(k, _)| k == key).map(|(_, v)| v),
            _ => None,
        }
    }

    /// The value at a dotted path: a key written with dots first, then
    /// through objects at each dot in turn.
    fn at_path(&self, path: &[u16]) -> Option<&J> {
        if let Some(v) = self.get_units(path) {
            return Some(v);
        }
        let dot = b'.' as u16;
        for at in 1..path.len() {
            if path[at] != dot {
                continue;
            }
            if let Some(inner @ J::Obj(_)) = self.get_units(&path[..at]) {
                if let Some(found) = inner.at_path(&path[at + 1..]) {
                    return Some(found);
                }
            }
        }
        None
    }

    /// Compact JSON as JavaScript's `JSON.stringify` writes it.
    fn write(&self, out: &mut String) {
        match self {
            J::Null => out.push_str("null"),
            J::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
            J::Num(n) => out.push_str(n),
            J::Str(s) => write_str(s, out),
            J::Arr(items) => {
                out.push('[');
                for (i, item) in items.iter().enumerate() {
                    if i > 0 {
                        out.push(',');
                    }
                    item.write(out);
                }
                out.push(']');
            }
            J::Obj(entries) => {
                out.push('{');
                for (i, (key, value)) in entries.iter().enumerate() {
                    if i > 0 {
                        out.push(',');
                    }
                    write_str(key, out);
                    out.push(':');
                    value.write(out);
                }
                out.push('}');
            }
        }
    }
}

/// A string quoted as `JSON.stringify` does: `"` and `\` escaped, control
/// characters as `\n`-style or `\u00xx`, lone surrogates as `\udxxx`, the
/// rest as is.
fn write_str(units: &[u16], out: &mut String) {
    out.push('"');
    for c in char::decode_utf16(units.iter().copied()) {
        match c {
            Ok('"') => out.push_str("\\\""),
            Ok('\\') => out.push_str("\\\\"),
            Ok('\u{8}') => out.push_str("\\b"),
            Ok('\t') => out.push_str("\\t"),
            Ok('\n') => out.push_str("\\n"),
            Ok('\u{c}') => out.push_str("\\f"),
            Ok('\r') => out.push_str("\\r"),
            Ok(c) if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            Ok(c) => out.push(c),
            Err(lone) => out.push_str(&format!("\\u{:04x}", lone.unpaired_surrogate())),
        }
    }
    out.push('"');
}

/// A number's text as JavaScript writes it after reading it: whole numbers
/// past 2^53 keep their digits (the page read them as BigInt), the rest go
/// through a double.
fn js_number(text: &str) -> String {
    let n: f64 = text.parse().unwrap_or(0.0);
    let whole = !text.contains(['.', 'e', 'E']);
    if whole && n.abs() > 9_007_199_254_740_991.0 {
        return text.to_owned();
    }
    // Past a double's range JavaScript has Infinity, which JSON writes as null.
    if !n.is_finite() {
        return "null".to_owned();
    }
    js_double(n)
}

/// `Number.prototype.toString` for a finite double.
fn js_double(n: f64) -> String {
    if n == 0.0 {
        return "0".to_owned();
    }
    let sign = if n < 0.0 { "-" } else { "" };
    // Rust's shortest round-trip digits, as `d.ddde±x`.
    let sci = format!("{:e}", n.abs());
    let (mantissa, exp) = sci.split_once('e').unwrap_or((&sci, "0"));
    let digits: String = mantissa.chars().filter(|c| *c != '.').collect();
    let k = digits.len() as i32;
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
        let e = if e < 0 {
            format!("-{}", -e)
        } else {
            format!("+{e}")
        };
        if k == 1 {
            format!("{digits}e{e}")
        } else {
            format!("{}.{}e{e}", &digits[..1], &digits[1..])
        }
    };
    format!("{sign}{body}")
}

/// A small JSON reader keeping what `serde_json` would lose: key order with
/// a repeated key's last value in its first place, lone surrogates, number
/// text.
struct Reader<'a> {
    text: &'a [u8],
    pos: usize,
}

impl<'a> Reader<'a> {
    fn parse(text: &'a str) -> Option<J> {
        let mut r = Reader {
            text: text.as_bytes(),
            pos: 0,
        };
        let v = r.value()?;
        r.space();
        (r.pos == r.text.len()).then_some(v)
    }

    fn space(&mut self) {
        while matches!(self.text.get(self.pos), Some(b' ' | b'\t' | b'\n' | b'\r')) {
            self.pos += 1;
        }
    }

    fn eat(&mut self, b: u8) -> bool {
        self.space();
        if self.text.get(self.pos) == Some(&b) {
            self.pos += 1;
            true
        } else {
            false
        }
    }

    fn word(&mut self, w: &str, v: J) -> Option<J> {
        self.text[self.pos..].starts_with(w.as_bytes()).then(|| {
            self.pos += w.len();
            v
        })
    }

    fn value(&mut self) -> Option<J> {
        self.space();
        match *self.text.get(self.pos)? {
            b'{' => {
                self.pos += 1;
                let mut entries: Vec<(Vec<u16>, J)> = Vec::new();
                if self.eat(b'}') {
                    return Some(J::Obj(entries));
                }
                loop {
                    self.space();
                    let key = self.string()?;
                    if !self.eat(b':') {
                        return None;
                    }
                    let value = self.value()?;
                    match entries.iter_mut().find(|(k, _)| *k == key) {
                        Some(slot) => slot.1 = value,
                        None => entries.push((key, value)),
                    }
                    if self.eat(b',') {
                        continue;
                    }
                    return self.eat(b'}').then_some(J::Obj(entries));
                }
            }
            b'[' => {
                self.pos += 1;
                let mut items = Vec::new();
                if self.eat(b']') {
                    return Some(J::Arr(items));
                }
                loop {
                    items.push(self.value()?);
                    if self.eat(b',') {
                        continue;
                    }
                    return self.eat(b']').then_some(J::Arr(items));
                }
            }
            b'"' => self.string().map(J::Str),
            b't' => self.word("true", J::Bool(true)),
            b'f' => self.word("false", J::Bool(false)),
            b'n' => self.word("null", J::Null),
            _ => {
                let start = self.pos;
                while matches!(
                    self.text.get(self.pos),
                    Some(b'-' | b'+' | b'.' | b'e' | b'E' | b'0'..=b'9')
                ) {
                    self.pos += 1;
                }
                let raw = std::str::from_utf8(&self.text[start..self.pos]).ok()?;
                raw.parse::<f64>().ok()?;
                Some(J::Num(js_number(raw)))
            }
        }
    }

    fn string(&mut self) -> Option<Vec<u16>> {
        if self.text.get(self.pos) != Some(&b'"') {
            return None;
        }
        self.pos += 1;
        let mut units = Vec::new();
        loop {
            let start = self.pos;
            while !matches!(self.text.get(self.pos), Some(b'"' | b'\\') | None) {
                self.pos += 1;
            }
            let plain = std::str::from_utf8(&self.text[start..self.pos]).ok()?;
            units.extend(plain.encode_utf16());
            match *self.text.get(self.pos)? {
                b'"' => {
                    self.pos += 1;
                    return Some(units);
                }
                _ => {
                    let esc = *self.text.get(self.pos + 1)?;
                    self.pos += 2;
                    units.push(match esc {
                        b'"' => b'"' as u16,
                        b'\\' => b'\\' as u16,
                        b'/' => b'/' as u16,
                        b'b' => 8,
                        b'f' => 12,
                        b'n' => 10,
                        b'r' => 13,
                        b't' => 9,
                        b'u' => {
                            let hex =
                                std::str::from_utf8(self.text.get(self.pos..self.pos + 4)?).ok()?;
                            self.pos += 4;
                            u16::from_str_radix(hex, 16).ok()?
                        }
                        _ => return None,
                    });
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(file: HitFile, hits: &[&str]) -> String {
        let mut w = HitWriter::new(&file);
        let mut out = Vec::new();
        w.head(&mut out);
        for hit in hits {
            w.push(hit, &mut out);
        }
        w.tail(&mut out);
        String::from_utf8(out).unwrap()
    }

    fn file(format: HitFormat) -> HitFile {
        HitFile {
            format,
            ..HitFile::default()
        }
    }

    const A: &str = r#"{"_index":"i","_id":"1","_source":{"name":"Zoë \u00e9\ud83d\ude00","n":1.50,"big":12345678901234567890,"e":1e21,"s":0.0000001,"deep":{"a":[1,{"b":null}]},"2":"two","1":"one"}}"#;
    const B: &str = r#"{ "_index": "i", "_id": "2", "_routing": "r", "_source": { "q": "say \"hi\", ok\n", "x": "\ud800" } }"#;
    const C: &str = r#"{"_index":"i","_id":"3"}"#;

    #[test]
    fn ndjson_writes_sources_as_javascript_did() {
        assert_eq!(
            run(file(HitFormat::Ndjson), &[A, B, C]),
            "{\"name\":\"Zoë é😀\",\"n\":1.5,\"big\":12345678901234567890,\"e\":1e+21,\"s\":1e-7,\"deep\":{\"a\":[1,{\"b\":null}]},\"2\":\"two\",\"1\":\"one\"}\n\
             {\"q\":\"say \\\"hi\\\", ok\\n\",\"x\":\"\\ud800\"}\n\
             {}\n"
        );
    }

    #[test]
    fn ndjson_meta_keeps_hits_as_they_are() {
        assert_eq!(run(file(HitFormat::NdjsonMeta), &[B]), format!("{B}\n"));
    }

    #[test]
    fn json_array() {
        assert_eq!(run(file(HitFormat::Json), &[]), "[]\n");
        assert_eq!(run(file(HitFormat::Json), &[C, C]), "[\n  {},\n  {}\n]\n");
    }

    #[test]
    fn bulk_and_dump() {
        let want = "{\"index\":{\"_id\":\"2\",\"routing\":\"r\"}}\n{\"q\":\"say \\\"hi\\\", ok\\n\",\"x\":\"\\ud800\"}\n\
                    {\"index\":{}}\n{}\n";
        assert_eq!(
            run(file(HitFormat::Bulk), &[B, r#"{"_source":null}"#]),
            want
        );
        let dump = HitFile {
            format: HitFormat::Dump,
            head: "# PUT /i\n# {}\n".into(),
            ..HitFile::default()
        };
        assert_eq!(
            run(dump, &[B, r#"{"_source":null}"#]),
            format!("# PUT /i\n# {{}}\n{want}")
        );
    }

    #[test]
    fn csv_quotes_paths_and_missing_fields() {
        let csv = HitFile {
            format: HitFormat::Csv,
            fields: vec![
                "name".into(),
                "deep.a".into(),
                "q".into(),
                "n".into(),
                "big".into(),
                "a,b".into(),
            ],
            with_id: true,
            head: String::new(),
        };
        assert_eq!(
            run(
                csv,
                &[
                    A,
                    B,
                    C,
                    r#"{"_id":"4","_source":{"a.b":true,"deep":{"a":"x"},"deep.a":"dotted"}}"#
                ]
            ),
            "_id,name,deep.a,q,n,big,\"a,b\"\r\n\
             1,Zoë é😀,\"[1,{\"\"b\"\":null}]\",,1.5,12345678901234567890,\r\n\
             2,,,\"say \"\"hi\"\", ok\n\",,,\r\n\
             3,,,,,,\r\n\
             4,,dotted,,,,\r\n"
        );
    }

    #[test]
    fn numbers_print_as_javascript() {
        for (raw, want) in [
            ("1.0", "1"),
            ("-0", "0"),
            ("1e3", "1000"),
            ("123456789012345678901234", "123456789012345678901234"),
            ("1.5e300", "1.5e+300"),
            ("0.000001", "0.000001"),
            ("9007199254740991", "9007199254740991"),
            ("100", "100"),
        ] {
            assert_eq!(js_number(raw), want, "{raw}");
        }
    }
}
