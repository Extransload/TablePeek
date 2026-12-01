//! Export files written by the server straight to the user's disk.
//!
//! Rows arrive a batch at a time and are formatted here as the page used to
//! format them (web/src/export.ts and web/src/xlsx.ts), so a file made here
//! reads the same as one the page made. Everything goes to `<name>.part`
//! next to the chosen path and is renamed to it only once the whole file is
//! written and synced; a part file left unfinished is removed when dropped,
//! so no half-written file ever carries the final name.

use std::collections::HashSet;
use std::fmt::Write as _;
use std::fs::{File, OpenOptions};
use std::io::{self, BufWriter, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

use flate2::write::GzEncoder;
use serde::Deserialize;
use tablepeek_engine::{batch_cell, sql_log::Dialect, Cell, QueryData};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

use crate::sql_literal::{js_number, js_trim, literal, non_finite_text, InsertColumn};

/// Buffer between the formatter and the disk.
const WRITE_BUFFER: usize = 1 << 20;
/// Formatted text held before it is handed to the file.
const SPILL_AT: usize = 1 << 20;
/// Rows to one INSERT statement, as the page writes them, or fewer once the
/// statement's text reaches INSERT_BYTES: a restore sends each statement as
/// one packet, and MySQL refuses one over `max_allowed_packet` (4 MiB on
/// 5.7, 16 MiB on MariaDB, 64 MiB on 8.0), so rows of large text go a few
/// to a statement, as mysqldump's extended inserts do.
const INSERT_CHUNK: usize = 1000;
const INSERT_BYTES: usize = 1 << 20;
/// The largest whole number JavaScript holds exactly; the page reads larger
/// int64 values as text.
const MAX_SAFE_INTEGER: i64 = (1 << 53) - 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Format {
    Csv,
    Json,
    Sql,
    Xlsx,
    /// Bytes formatted elsewhere, written as they come: a document store's
    /// or a search index's export, a file the database holds (a binary
    /// cell, a GridFS file, a key's value). Every item is native.
    Raw,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(default)]
pub struct CsvOptions {
    pub header: bool,
    pub bom: bool,
    pub delimiter: String,
    /// "" never quotes.
    pub quote: String,
    pub line_break: String,
    pub decimal: String,
    pub null_as_empty: bool,
    pub line_break_as_space: bool,
}

impl Default for CsvOptions {
    fn default() -> Self {
        Self {
            header: true,
            bom: false,
            delimiter: ",".into(),
            quote: "\"".into(),
            line_break: "\r\n".into(),
            decimal: ".".into(),
            null_as_empty: true,
            line_break_as_space: false,
        }
    }
}

/// One column to write, matched to the read's columns by name.
#[derive(Debug, Clone, Deserialize)]
pub struct ColumnSpec {
    pub name: String,
    /// The name as SQL writes it; None quotes it by the dialect's rule.
    #[serde(default)]
    pub quoted: Option<String>,
    /// Text that is a number (DECIMAL): a decimal comma in CSV, a number in Excel.
    #[serde(default)]
    pub numeric: bool,
    /// Hex text written as a binary literal in SQL.
    #[serde(default)]
    pub binary: bool,
    /// The declared type, for CQL's literals.
    #[serde(default)]
    pub declared: Option<String>,
}

pub struct ExportSpec {
    /// The final absolute path.
    pub path: PathBuf,
    pub overwrite: bool,
    pub format: Format,
    /// CSV, JSON and SQL in one file only; ignored for xlsx and zip.
    pub gzip: bool,
    /// CSV or JSON with several items: one zip entry per item.
    pub zip: bool,
    pub csv: CsvOptions,
    /// Required for SQL.
    pub dialect: Option<Dialect>,
}

pub struct ItemSpec<'a> {
    /// The zip entry's file name (zip) or the sheet title (xlsx).
    pub entry: &'a str,
    /// The table INSERTs go into (sql).
    pub target: &'a str,
    /// The columns to write, in this order; empty writes every read column.
    pub columns: &'a [ColumnSpec],
    /// One row per INSERT (CQL, Oracle).
    pub single_row: bool,
    /// Bytes come formatted by the database (ClickHouse): no CSV header and
    /// no JSON brackets are added; the BOM still is.
    pub native: bool,
}

#[derive(Debug)]
pub enum ExportError {
    Exists(PathBuf),
    Io {
        what: &'static str,
        error: io::Error,
    },
    Invalid(String),
}

impl ExportError {
    pub fn api(&self) -> crate::ApiError {
        match self {
            ExportError::Exists(path) => crate::ApiError::new(
                "file_exists",
                format!("같은 이름의 파일이 이미 있습니다: {}", path.display()),
            ),
            ExportError::Io { error, .. } if error.kind() == io::ErrorKind::StorageFull => {
                crate::ApiError::new(
                    "disk_full",
                    "디스크 공간이 부족합니다. 공간을 확보한 뒤 다시 시도하세요",
                )
            }
            ExportError::Io { what, error } => {
                crate::ApiError::new("fs_error", format!("{what}하지 못했습니다: {error}"))
            }
            ExportError::Invalid(message) => {
                crate::ApiError::new("invalid_request", message.clone())
            }
        }
    }
}

impl std::fmt::Display for ExportError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.api().message)
    }
}

fn io_error(what: &'static str) -> impl FnOnce(io::Error) -> ExportError {
    move |error| ExportError::Io { what, error }
}

fn zip_error(error: zip::result::ZipError) -> ExportError {
    let error = match error {
        zip::result::ZipError::Io(error) => error,
        other => io::Error::other(other),
    };
    ExportError::Io {
        what: "압축 파일을 쓰지",
        error,
    }
}

/// The file being written, under `<name>.part` until finished.
pub struct PartFile {
    path: PathBuf,
    part: PathBuf,
    overwrite: bool,
    file: Option<BufWriter<File>>,
    pos: u64,
    len: u64,
    finished: bool,
}

impl PartFile {
    /// Opens `<file name>.part` next to `path` (absolute, in a folder that
    /// exists, not there yet unless `overwrite`). A part file left by a
    /// crash is replaced.
    pub fn create(path: &Path, overwrite: bool) -> Result<PartFile, ExportError> {
        if !path.is_absolute() {
            return Err(ExportError::Invalid(format!(
                "절대 경로가 아닙니다: {}",
                path.display()
            )));
        }
        let (Some(parent), Some(name)) = (path.parent(), path.file_name()) else {
            return Err(ExportError::Invalid(format!(
                "파일 이름이 없습니다: {}",
                path.display()
            )));
        };
        if !parent.is_dir() {
            return Err(ExportError::Invalid(format!(
                "폴더가 없습니다: {}",
                parent.display()
            )));
        }
        if !overwrite && path.symlink_metadata().is_ok() {
            return Err(ExportError::Exists(path.to_path_buf()));
        }
        let mut part_name = name.to_os_string();
        part_name.push(".part");
        let part = parent.join(part_name);
        match std::fs::remove_file(&part) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => {
                return Err(io_error("이전 임시 파일을 지우지")(error));
            }
            _ => {}
        }
        let file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&part)
            .map_err(io_error("파일을 만들지"))?;
        Ok(PartFile {
            path: path.to_path_buf(),
            part,
            overwrite,
            file: Some(BufWriter::with_capacity(WRITE_BUFFER, file)),
            pos: 0,
            len: 0,
            finished: false,
        })
    }

    /// Bytes written so far.
    pub fn bytes(&self) -> u64 {
        self.len
    }

    /// Flushes and syncs the file and renames it to the final path; its size.
    pub fn finish(mut self) -> Result<u64, ExportError> {
        let Some(file) = self.file.take() else {
            return Err(ExportError::Invalid("이미 닫힌 파일입니다".into()));
        };
        let file = file
            .into_inner()
            .map_err(|error| io_error("파일을 쓰지")(error.into_error()))?;
        file.sync_all().map_err(io_error("파일을 쓰지"))?;
        drop(file);
        if !self.overwrite && self.path.symlink_metadata().is_ok() {
            return Err(ExportError::Exists(self.path.clone()));
        }
        std::fs::rename(&self.part, &self.path).map_err(io_error("파일 이름을 바꾸지"))?;
        self.finished = true;
        Ok(self.len)
    }

    fn writer(&mut self) -> io::Result<&mut BufWriter<File>> {
        self.file
            .as_mut()
            .ok_or_else(|| io::Error::other("file closed"))
    }
}

impl Write for PartFile {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        let n = self.writer()?.write(buf)?;
        self.pos += n as u64;
        self.len = self.len.max(self.pos);
        Ok(n)
    }

    fn flush(&mut self) -> io::Result<()> {
        self.writer()?.flush()
    }
}

// The zip writer goes back to fill in each entry's sizes.
impl Seek for PartFile {
    fn seek(&mut self, pos: SeekFrom) -> io::Result<u64> {
        self.pos = self.writer()?.seek(pos)?;
        self.len = self.len.max(self.pos);
        Ok(self.pos)
    }
}

impl Drop for PartFile {
    fn drop(&mut self) {
        if !self.finished {
            drop(self.file.take());
            let _ = std::fs::remove_file(&self.part);
        }
    }
}

enum Sink {
    Plain(PartFile),
    Gzip(GzEncoder<PartFile>),
    Zip(Box<ZipWriter<PartFile>>),
}

impl Sink {
    fn bytes(&self) -> u64 {
        match self {
            Sink::Plain(part) => part.bytes(),
            Sink::Gzip(encoder) => encoder.get_ref().bytes(),
            Sink::Zip(zip) => zip.get_ref().map_or(0, PartFile::bytes),
        }
    }

    fn put(&mut self, bytes: &[u8]) -> Result<(), ExportError> {
        let result = match self {
            Sink::Plain(part) => part.write_all(bytes),
            Sink::Gzip(encoder) => encoder.write_all(bytes),
            Sink::Zip(zip) => zip.write_all(bytes),
        };
        result.map_err(io_error("파일을 쓰지"))
    }

    fn start_entry(&mut self, name: &str, deflate: bool) -> Result<(), ExportError> {
        let Sink::Zip(zip) = self else {
            return Ok(());
        };
        let method = if deflate {
            CompressionMethod::Deflated
        } else {
            CompressionMethod::Stored
        };
        let options = SimpleFileOptions::default()
            .compression_method(method)
            .large_file(true);
        zip.start_file(name, options).map_err(zip_error)
    }

    /// Writes `buf` out and empties it.
    fn spill(&mut self, buf: &mut String) -> Result<(), ExportError> {
        if !buf.is_empty() {
            self.put(buf.as_bytes())?;
            buf.clear();
        }
        Ok(())
    }
}

/// The item being written.
struct Item {
    entry: String,
    target: String,
    specs: Vec<ColumnSpec>,
    single_row: bool,
    native: bool,
    /// Whether the columns are known (the first batch came).
    started: bool,
    /// Read column index of each column written.
    pick: Vec<usize>,
    numeric: Vec<bool>,
    rows: u64,
    inserts: Vec<InsertColumn>,
    /// Rows in the INSERT statement left open, 0 when none is.
    in_chunk: usize,
    /// Bytes of that statement so far.
    chunk_bytes: usize,
    /// JSON keys (escaped, quoted) with the written column each takes its value from.
    keys: Vec<(String, usize)>,
    sheet: Option<Sheet>,
}

pub struct Export {
    sink: Sink,
    format: Format,
    csv: CsvOptions,
    dialect: Option<Dialect>,
    zip: bool,
    buf: String,
    item: Option<Item>,
    /// Sheet names in workbook order, and their lowercase forms in use.
    sheets: Vec<String>,
    sheet_names: HashSet<String>,
}

impl Export {
    pub fn create(spec: ExportSpec) -> Result<Export, ExportError> {
        if spec.format == Format::Sql && spec.dialect.is_none() {
            return Err(ExportError::Invalid(
                "SQL 내보내기에 데이터베이스 종류가 없습니다".into(),
            ));
        }
        let zip = spec.zip && matches!(spec.format, Format::Csv | Format::Json);
        let part = PartFile::create(&spec.path, spec.overwrite)?;
        let sink = if zip || spec.format == Format::Xlsx {
            Sink::Zip(Box::new(ZipWriter::new(part)))
        } else if spec.gzip {
            Sink::Gzip(GzEncoder::new(part, flate2::Compression::default()))
        } else {
            Sink::Plain(part)
        };
        Ok(Export {
            sink,
            format: spec.format,
            csv: spec.csv,
            dialect: spec.dialect,
            zip,
            buf: String::new(),
            item: None,
            sheets: Vec::new(),
            sheet_names: HashSet::new(),
        })
    }

    pub fn begin_item(&mut self, item: ItemSpec<'_>) -> Result<(), ExportError> {
        if self.item.is_some() {
            return Err(ExportError::Invalid("이전 항목이 끝나지 않았습니다".into()));
        }
        if self.zip {
            self.sink.start_entry(item.entry, true)?;
        }
        if self.format == Format::Csv && self.csv.bom {
            self.sink.put("\u{feff}".as_bytes())?;
        }
        if self.format == Format::Json && !item.native {
            self.sink.put(b"[")?;
        }
        self.item = Some(Item {
            entry: item.entry.to_owned(),
            target: item.target.to_owned(),
            specs: item.columns.to_vec(),
            single_row: item.single_row,
            native: item.native,
            started: false,
            pick: Vec::new(),
            numeric: Vec::new(),
            rows: 0,
            inserts: Vec::new(),
            in_chunk: 0,
            chunk_bytes: 0,
            keys: Vec::new(),
            sheet: None,
        });
        Ok(())
    }

    /// Raw text (the SQL head, an item's before/after, the tail).
    /// An INSERT left open by the rows is closed first, so the text never
    /// lands inside a statement.
    pub fn write_text(&mut self, text: &str) -> Result<(), ExportError> {
        if let Some(item) = self.item.as_mut() {
            if item.in_chunk > 0 {
                item.in_chunk = 0;
                self.sink.put(b";\n")?;
            }
        }
        self.sink.put(text.as_bytes())
    }

    pub fn write_native(&mut self, bytes: &[u8]) -> Result<(), ExportError> {
        self.sink.put(bytes)
    }

    pub fn write_batch(&mut self, batch: &QueryData) -> Result<(), ExportError> {
        let Some(item) = self.item.as_mut() else {
            return Err(ExportError::Invalid("항목이 시작되지 않았습니다".into()));
        };
        if !item.started {
            self.start_columns(Some(&batch.columns))?;
        }
        let Export {
            sink,
            format,
            csv,
            dialect,
            buf,
            item,
            sheets,
            sheet_names,
            ..
        } = self;
        let Some(item) = item.as_mut() else {
            return Ok(());
        };
        match format {
            Format::Csv => {
                let mut scratch = String::new();
                for rb in &batch.batches {
                    for row in 0..rb.num_rows() {
                        for (c, &read) in item.pick.iter().enumerate() {
                            if c > 0 {
                                buf.push_str(&csv.delimiter);
                            }
                            csv_field(
                                buf,
                                &mut scratch,
                                batch_cell(rb, read, row),
                                csv,
                                item.numeric[c],
                            );
                        }
                        buf.push_str(&csv.line_break);
                        if buf.len() >= SPILL_AT {
                            sink.spill(buf)?;
                        }
                    }
                }
            }
            Format::Json => {
                for rb in &batch.batches {
                    for row in 0..rb.num_rows() {
                        buf.push_str(if item.rows == 0 { "\n  " } else { ",\n  " });
                        json_row(buf, &item.keys, |c| batch_cell(rb, item.pick[c], row));
                        item.rows += 1;
                        if buf.len() >= SPILL_AT {
                            sink.spill(buf)?;
                        }
                    }
                }
            }
            Format::Sql => {
                let dialect = dialect.unwrap_or(Dialect::Sqlite);
                if item.inserts.is_empty() {
                    return Ok(());
                }
                let chunk_rows = if item.single_row { 1 } else { INSERT_CHUNK };
                for rb in &batch.batches {
                    for row in 0..rb.num_rows() {
                        let row_start = buf.len();
                        if item.in_chunk == 0 {
                            item.chunk_bytes = 0;
                            buf.push_str("INSERT INTO ");
                            buf.push_str(&item.target);
                            buf.push_str(" (");
                            for (c, column) in item.inserts.iter().enumerate() {
                                if c > 0 {
                                    buf.push_str(", ");
                                }
                                buf.push_str(&column.quoted);
                            }
                            buf.push_str(") VALUES\n  (");
                        } else {
                            buf.push_str(",\n  (");
                        }
                        for (c, column) in item.inserts.iter().enumerate() {
                            if c > 0 {
                                buf.push_str(", ");
                            }
                            literal(buf, dialect, column, batch_cell(rb, item.pick[c], row));
                        }
                        buf.push(')');
                        item.in_chunk += 1;
                        item.chunk_bytes += buf.len() - row_start;
                        if item.in_chunk == chunk_rows || item.chunk_bytes >= INSERT_BYTES {
                            buf.push_str(";\n");
                            item.in_chunk = 0;
                        }
                        if buf.len() >= SPILL_AT {
                            sink.spill(buf)?;
                        }
                    }
                }
            }
            Format::Xlsx => {
                let Some(sheet) = item.sheet.as_mut() else {
                    return Ok(());
                };
                for rb in &batch.batches {
                    for row in 0..rb.num_rows() {
                        if sheet.rows >= MAX_SHEET_ROWS {
                            sink.spill(buf)?;
                            sheet.close(sink)?;
                            sheet.open(sink, &item.entry, sheets, sheet_names)?;
                        }
                        sheet.rows += 1;
                        sheet.row(buf, |c| batch_cell(rb, item.pick[c], row), &item.numeric);
                        if sheet.pending.is_some() {
                            if sheet.sampled >= WIDTH_SAMPLE {
                                sheet.fix(sink, buf)?;
                            }
                        } else if buf.len() >= SPILL_AT {
                            sink.spill(buf)?;
                        }
                    }
                }
                if let Some(pending) = sheet.pending.as_mut() {
                    pending.push_str(buf);
                    buf.clear();
                }
            }
            Format::Raw => {
                return Err(ExportError::Invalid(
                    "이 내보내기는 행을 받지 않습니다".into(),
                ))
            }
        }
        sink.spill(buf)
    }

    /// Settles the item's columns: from the read (`names`), or from its
    /// specs when no batch came.
    fn start_columns(&mut self, names: Option<&[String]>) -> Result<(), ExportError> {
        let Some(item) = self.item.as_mut() else {
            return Ok(());
        };
        item.started = true;
        let spec_names: Vec<String>;
        let names = match names {
            Some(names) => names,
            None => {
                spec_names = item.specs.iter().map(|spec| spec.name.clone()).collect();
                &spec_names
            }
        };
        // Only the listed columns, in their order; none listed takes them all.
        item.pick = if item.specs.is_empty() {
            (0..names.len()).collect()
        } else {
            item.specs
                .iter()
                .filter_map(|spec| names.iter().position(|name| *name == spec.name))
                .collect()
        };
        let spec_of = |name: &str| item.specs.iter().find(|spec| spec.name == name);
        let out_names: Vec<&str> = item.pick.iter().map(|&i| names[i].as_str()).collect();
        item.numeric = out_names
            .iter()
            .map(|name| spec_of(name).is_some_and(|spec| spec.numeric))
            .collect();
        match self.format {
            Format::Csv => {
                if self.csv.header {
                    let mut scratch = String::new();
                    for (c, name) in out_names.iter().enumerate() {
                        if c > 0 {
                            self.buf.push_str(&self.csv.delimiter);
                        }
                        csv_field(
                            &mut self.buf,
                            &mut scratch,
                            Cell::Text(name),
                            &self.csv,
                            false,
                        );
                    }
                    self.buf.push_str(&self.csv.line_break);
                }
            }
            Format::Json => item.keys = json_keys(&out_names),
            Format::Sql => {
                let dialect = self.dialect.unwrap_or(Dialect::Sqlite);
                item.inserts = out_names
                    .iter()
                    .map(|name| {
                        let spec = spec_of(name);
                        InsertColumn {
                            quoted: spec
                                .and_then(|spec| spec.quoted.clone())
                                .unwrap_or_else(|| quote_ident(dialect, name)),
                            binary: spec.is_some_and(|spec| spec.binary),
                            declared: spec.and_then(|spec| spec.declared.clone()),
                        }
                    })
                    .collect();
            }
            Format::Xlsx => {
                if out_names.len() > MAX_COLUMNS {
                    return Err(ExportError::Invalid(
                        "Excel 시트에는 열을 16,384개까지 넣을 수 있습니다".into(),
                    ));
                }
                let mut sheet = Sheet {
                    columns: out_names.iter().map(|name| name.to_string()).collect(),
                    refs: (0..out_names.len()).map(column_name).collect(),
                    widths: out_names
                        .iter()
                        .map(|name| (display_width(name) + 2).max(8))
                        .collect(),
                    sampled: 0,
                    rows: 0,
                    made: 0,
                    entry: String::new(),
                    pending: Some(String::new()),
                };
                sheet.open(
                    &mut self.sink,
                    &item.entry,
                    &mut self.sheets,
                    &mut self.sheet_names,
                )?;
                item.sheet = Some(sheet);
            }
            Format::Raw => {}
        }
        self.sink.spill(&mut self.buf)
    }

    pub fn end_item(&mut self) -> Result<(), ExportError> {
        let Some(item) = self.item.as_ref() else {
            return Err(ExportError::Invalid("항목이 시작되지 않았습니다".into()));
        };
        // An empty read still gets its header (and its sheet).
        if !item.started
            && !item.native
            && (self.format == Format::Xlsx
                || (self.format == Format::Csv && !item.specs.is_empty()))
        {
            self.start_columns(None)?;
        }
        let Some(mut item) = self.item.take() else {
            return Ok(());
        };
        match self.format {
            Format::Json if !item.native => {
                self.sink.put(if item.rows == 0 { b"]" } else { b"\n]" })?;
            }
            Format::Sql if item.in_chunk > 0 => self.sink.put(b";\n")?,
            Format::Xlsx => {
                if let Some(sheet) = item.sheet.as_mut() {
                    if sheet.pending.is_some() {
                        sheet.fix(&mut self.sink, &mut self.buf)?;
                    }
                    sheet.close(&mut self.sink)?;
                }
            }
            _ => {}
        }
        Ok(())
    }

    /// Bytes on disk so far.
    pub fn bytes(&self) -> u64 {
        self.sink.bytes()
    }

    pub fn finish(mut self) -> Result<u64, ExportError> {
        if self.item.is_some() {
            self.end_item()?;
        }
        if self.format == Format::Xlsx {
            if self.sheets.is_empty() {
                let mut sheet = Sheet {
                    columns: Vec::new(),
                    refs: Vec::new(),
                    widths: Vec::new(),
                    sampled: 0,
                    rows: 0,
                    made: 0,
                    entry: String::new(),
                    pending: None,
                };
                sheet.open(&mut self.sink, "", &mut self.sheets, &mut self.sheet_names)?;
                sheet.close(&mut self.sink)?;
            }
            self.workbook()?;
        }
        match self.sink {
            Sink::Plain(part) => part.finish(),
            Sink::Gzip(encoder) => encoder.finish().map_err(io_error("파일을 쓰지"))?.finish(),
            Sink::Zip(zip) => (*zip).finish().map_err(zip_error)?.finish(),
        }
    }

    /// The workbook's package parts around its sheets.
    fn workbook(&mut self) -> Result<(), ExportError> {
        let count = self.sheets.len();
        let mut text = String::new();
        text.push_str(XML_HEAD);
        text.push_str(
            "<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\">\
             <Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/>\
             <Default Extension=\"xml\" ContentType=\"application/xml\"/>\
             <Override PartName=\"/xl/workbook.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml\"/>\
             <Override PartName=\"/xl/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml\"/>",
        );
        for n in 1..=count {
            let _ = write!(
                text,
                "<Override PartName=\"/xl/worksheets/sheet{n}.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/>"
            );
        }
        text.push_str("</Types>");
        self.part("[Content_Types].xml", &mut text)?;

        let _ = write!(
            text,
            "{XML_HEAD}<Relationships xmlns=\"{PKG_REL_NS}\"><Relationship Id=\"rId1\" Type=\"{REL_NS}/officeDocument\" Target=\"xl/workbook.xml\"/></Relationships>"
        );
        self.part("_rels/.rels", &mut text)?;

        let _ = write!(
            text,
            "{XML_HEAD}<workbook xmlns=\"{MAIN_NS}\" xmlns:r=\"{REL_NS}\"><sheets>"
        );
        for (index, name) in self.sheets.iter().enumerate() {
            text.push_str("<sheet name=\"");
            xml_text(&mut text, name, true);
            let _ = write!(text, "\" sheetId=\"{0}\" r:id=\"rId{0}\"/>", index + 1);
        }
        text.push_str("</sheets></workbook>");
        self.part("xl/workbook.xml", &mut text)?;

        let _ = write!(text, "{XML_HEAD}<Relationships xmlns=\"{PKG_REL_NS}\">");
        for n in 1..=count {
            let _ = write!(
                text,
                "<Relationship Id=\"rId{n}\" Type=\"{REL_NS}/worksheet\" Target=\"worksheets/sheet{n}.xml\"/>"
            );
        }
        let _ = write!(
            text,
            "<Relationship Id=\"rId{}\" Type=\"{REL_NS}/styles\" Target=\"styles.xml\"/></Relationships>",
            count + 1
        );
        self.part("xl/_rels/workbook.xml.rels", &mut text)?;

        let _ = write!(
            text,
            "{XML_HEAD}<styleSheet xmlns=\"{MAIN_NS}\">\
             <fonts count=\"2\"><font><sz val=\"11\"/><name val=\"Calibri\"/></font><font><b/><sz val=\"11\"/><name val=\"Calibri\"/></font></fonts>\
             <fills count=\"2\"><fill><patternFill patternType=\"none\"/></fill><fill><patternFill patternType=\"gray125\"/></fill></fills>\
             <borders count=\"1\"><border><left/><right/><top/><bottom/><diagonal/></border></borders>\
             <cellStyleXfs count=\"1\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\"/></cellStyleXfs>\
             <cellXfs count=\"2\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\" xfId=\"0\"/>\
             <xf numFmtId=\"0\" fontId=\"1\" fillId=\"0\" borderId=\"0\" xfId=\"0\" applyFont=\"1\"/></cellXfs>\
             <cellStyles count=\"1\"><cellStyle name=\"Normal\" xfId=\"0\" builtinId=\"0\"/></cellStyles>\
             </styleSheet>"
        );
        self.part("xl/styles.xml", &mut text)
    }

    fn part(&mut self, name: &str, text: &mut String) -> Result<(), ExportError> {
        self.sink.start_entry(name, true)?;
        self.sink.spill(text)
    }
}

/// A name quoted as an identifier of `dialect`.
pub fn quote_ident(dialect: Dialect, name: &str) -> String {
    let (open, close) = match dialect {
        Dialect::MySql | Dialect::ClickHouse => ('`', '`'),
        Dialect::Mssql => ('[', ']'),
        Dialect::Sqlite | Dialect::Postgres | Dialect::Oracle | Dialect::Cql => ('"', '"'),
    };
    let mut out = String::with_capacity(name.len() + 2);
    out.push(open);
    for c in name.chars() {
        if c == close {
            out.push(close);
        }
        out.push(c);
    }
    out.push(close);
    out
}

// ---- CSV (csvField in web/src/export.ts) ----

/// The page's NUMERIC_TEXT: `^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$`.
fn is_numeric_text(text: &str) -> bool {
    let b = text.as_bytes();
    let mut i = 0;
    let digits = |i: &mut usize| {
        let start = *i;
        while *i < b.len() && b[*i].is_ascii_digit() {
            *i += 1;
        }
        *i - start
    };
    if i < b.len() && (b[i] == b'+' || b[i] == b'-') {
        i += 1;
    }
    let whole = digits(&mut i);
    if i < b.len() && b[i] == b'.' {
        i += 1;
        let fraction = digits(&mut i);
        if whole == 0 && fraction == 0 {
            return false;
        }
    } else if whole == 0 {
        return false;
    }
    if i < b.len() && (b[i] == b'e' || b[i] == b'E') {
        i += 1;
        if i < b.len() && (b[i] == b'+' || b[i] == b'-') {
            i += 1;
        }
        if digits(&mut i) == 0 {
            return false;
        }
    }
    i == b.len()
}

/// A number's text as the page shows it: JavaScript's `String(number)`.
fn number_text(out: &mut String, cell: Cell<'_>) {
    match cell {
        Cell::Int(value) => {
            let _ = write!(out, "{value}");
        }
        Cell::Float(value) if value.is_finite() => js_number(out, value),
        Cell::Float(value) => out.push_str(non_finite_text(value)),
        Cell::Text(text) => out.push_str(text),
        Cell::Null => {}
    }
}

fn csv_field(out: &mut String, text: &mut String, cell: Cell<'_>, o: &CsvOptions, numeric: bool) {
    if cell == Cell::Null {
        if !o.null_as_empty {
            out.push_str("NULL");
        }
        return;
    }
    text.clear();
    number_text(text, cell);
    let number = match cell {
        Cell::Int(_) | Cell::Float(_) => true,
        Cell::Text(value) => numeric && is_numeric_text(js_trim(value)),
        Cell::Null => false,
    };
    if o.decimal != "." && number {
        if let Some(at) = text.find('.') {
            text.replace_range(at..at + 1, &o.decimal);
        }
    }
    if o.line_break_as_space && text.contains(['\r', '\n']) {
        *text = text.replace("\r\n", " ").replace(['\r', '\n'], " ");
    }
    if !o.quote.is_empty()
        && (text.contains(o.quote.as_str())
            || text.contains(o.delimiter.as_str())
            || text.contains(['\n', '\r']))
    {
        out.push_str(&o.quote);
        let mut doubled = String::with_capacity(o.quote.len() * 2);
        doubled.push_str(&o.quote);
        doubled.push_str(&o.quote);
        out.push_str(&text.replace(o.quote.as_str(), &doubled));
        out.push_str(&o.quote);
    } else {
        out.push_str(text);
    }
}

// ---- JSON (jsonItems in web/src/export.ts) ----

/// A JavaScript array index ("0" to "4294967294"), which an object lists
/// before its other keys, in numeric order.
fn array_index(key: &str) -> Option<u32> {
    if key.is_empty()
        || (key.len() > 1 && key.starts_with('0'))
        || !key.bytes().all(|b| b.is_ascii_digit())
    {
        return None;
    }
    key.parse::<u32>().ok().filter(|&n| n != u32::MAX)
}

/// The object's keys as JSON.stringify lists them: one per name at its first
/// place holding the last same-named column's value, array indexes first.
fn json_keys(names: &[&str]) -> Vec<(String, usize)> {
    let mut keys: Vec<(&str, usize)> = Vec::with_capacity(names.len());
    for (c, name) in names.iter().enumerate() {
        match keys.iter_mut().find(|(key, _)| key == name) {
            Some(key) => key.1 = c,
            None => keys.push((name, c)),
        }
    }
    let (mut indexes, others): (Vec<_>, Vec<_>) = keys
        .into_iter()
        .partition(|(key, _)| array_index(key).is_some());
    indexes.sort_by_key(|(key, _)| array_index(key));
    indexes
        .into_iter()
        .chain(others)
        .map(|(key, c)| {
            let mut quoted = String::with_capacity(key.len() + 2);
            json_string(&mut quoted, key);
            (quoted, c)
        })
        .collect()
}

/// A string as JSON.stringify writes it.
fn json_string(out: &mut String, text: &str) {
    out.push('"');
    for c in text.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\u{8}' => out.push_str("\\b"),
            '\u{c}' => out.push_str("\\f"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                let _ = write!(out, "\\u{:04x}", c as u32);
            }
            c => out.push(c),
        }
    }
    out.push('"');
}

/// One row as `JSON.stringify(row, null, 2)` indented by two more spaces.
fn json_row<'a>(out: &mut String, keys: &[(String, usize)], cell: impl Fn(usize) -> Cell<'a>) {
    if keys.is_empty() {
        out.push_str("{}");
        return;
    }
    out.push('{');
    for (i, (key, c)) in keys.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        out.push_str("\n    ");
        out.push_str(key);
        out.push_str(": ");
        match cell(*c) {
            Cell::Null => out.push_str("null"),
            Cell::Int(value) if (-MAX_SAFE_INTEGER..=MAX_SAFE_INTEGER).contains(&value) => {
                let _ = write!(out, "{value}");
            }
            Cell::Int(value) => {
                let _ = write!(out, "\"{value}\"");
            }
            Cell::Float(value) if value.is_finite() => js_number(out, value),
            Cell::Float(_) => out.push_str("null"),
            Cell::Text(text) => json_string(out, text),
        }
    }
    out.push_str("\n  }");
}

// ---- XLSX (web/src/xlsx.ts) ----

const MAX_SHEET_ROWS: u64 = 1_048_576;
const MAX_COLUMNS: usize = 16_384;
const MAX_CELL_TEXT: usize = 32_767;
/// Column widths come from the header and the first rows.
const WIDTH_SAMPLE: usize = 200;
const MAX_WIDTH: usize = 60;

const XML_HEAD: &str = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n";
const MAIN_NS: &str = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL_NS: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PKG_REL_NS: &str = "http://schemas.openxmlformats.org/package/2006/relationships";

/// An item's sheets: the one being written, and what every one shares.
struct Sheet {
    columns: Vec<String>,
    refs: Vec<String>,
    widths: Vec<usize>,
    sampled: usize,
    /// Rows in the current sheet, the header included.
    rows: u64,
    /// Sheets made for the item so far.
    made: usize,
    /// The current sheet's zip entry.
    entry: String,
    /// The sheet's rows held until the widths are known (the first sheet's
    /// first rows); None once its entry is being written.
    pending: Option<String>,
}

impl Sheet {
    /// Starts a sheet: named from `title`, its header row first.
    fn open(
        &mut self,
        sink: &mut Sink,
        title: &str,
        sheets: &mut Vec<String>,
        used: &mut HashSet<String>,
    ) -> Result<(), ExportError> {
        let mut index = self.made;
        let mut name = xlsx_sheet_name(title, index);
        while !used.insert(name.to_lowercase()) {
            index += 1;
            name = xlsx_sheet_name(title, index);
        }
        sheets.push(name);
        self.made += 1;
        self.entry = format!("xl/worksheets/sheet{}.xml", sheets.len());
        self.rows = 0;
        let mut header = String::new();
        if !self.columns.is_empty() {
            self.rows = 1;
            header.push_str("<row r=\"1\">");
            for (c, name) in self.columns.iter().enumerate() {
                string_cell(&mut header, &self.refs[c], 1, name, " s=\"1\"");
            }
            header.push_str("</row>");
        }
        match self.pending.as_mut() {
            Some(pending) => pending.push_str(&header),
            None => {
                self.begin(sink)?;
                sink.put(header.as_bytes())?;
            }
        }
        Ok(())
    }

    /// Opens the sheet's entry and writes its start, the widths included.
    fn begin(&self, sink: &mut Sink) -> Result<(), ExportError> {
        sink.start_entry(&self.entry, true)?;
        let mut head = String::new();
        let _ = write!(head, "{XML_HEAD}<worksheet xmlns=\"{MAIN_NS}\">");
        if !self.widths.is_empty() {
            head.push_str("<cols>");
            for (index, width) in self.widths.iter().enumerate() {
                let _ = write!(
                    head,
                    "<col min=\"{0}\" max=\"{0}\" width=\"{width}\" customWidth=\"1\"/>",
                    index + 1
                );
            }
            head.push_str("</cols>");
        }
        head.push_str("<sheetData>");
        sink.put(head.as_bytes())
    }

    /// The widths are settled: writes the held rows, then `buf`.
    fn fix(&mut self, sink: &mut Sink, buf: &mut String) -> Result<(), ExportError> {
        self.begin(sink)?;
        if let Some(mut pending) = self.pending.take() {
            sink.spill(&mut pending)?;
        }
        sink.spill(buf)
    }

    fn close(&mut self, sink: &mut Sink) -> Result<(), ExportError> {
        sink.put(b"</sheetData></worksheet>")
    }

    fn row<'a>(&mut self, out: &mut String, cell: impl Fn(usize) -> Cell<'a>, numeric: &[bool]) {
        let line = self.rows;
        let _ = write!(out, "<row r=\"{line}\">");
        let mut text = String::new();
        for (c, col) in self.refs.iter().enumerate() {
            let value = cell(c);
            if value == Cell::Null {
                continue;
            }
            value_cell(out, col, line, value, numeric[c]);
            if self.sampled < WIDTH_SAMPLE {
                text.clear();
                match value {
                    // cellText's JSON.stringify writes NaN as null.
                    Cell::Float(v) if !v.is_finite() => text.push_str("null"),
                    _ => number_text(&mut text, value),
                }
                self.widths[c] = self.widths[c].max((display_width(&text) + 2).min(MAX_WIDTH));
            }
        }
        self.sampled += 1;
        out.push_str("</row>");
    }
}

pub(crate) fn xlsx_sheet_name(title: &str, index: usize) -> String {
    let replaced: String = title
        .chars()
        .map(|c| if "[]:*?/\\".contains(c) { '_' } else { c })
        .collect();
    let clean = js_trim(replaced.trim_matches('\''));
    let clean = if clean.is_empty() { "Sheet1" } else { clean };
    let suffix = if index == 0 {
        String::new()
    } else {
        format!(" ({})", index + 1)
    };
    let mut name: String = clean.chars().take(31 - suffix.len()).collect();
    name.push_str(&suffix);
    name
}

fn column_name(index: usize) -> String {
    let mut letters = Vec::new();
    let mut n = index + 1;
    while n > 0 {
        letters.push(b'A' + ((n - 1) % 26) as u8);
        n = (n - 1) / 26;
    }
    letters.reverse();
    String::from_utf8(letters).unwrap_or_default()
}

/// Wide (CJK) characters take about two columns; counted in UTF-16 units.
fn display_width(text: &str) -> usize {
    let mut width = 0;
    for c in text.chars() {
        if width >= MAX_WIDTH {
            break;
        }
        let per_unit = if c as u32 >= 0x1100 { 2 } else { 1 };
        width += per_unit * c.len_utf16();
    }
    width
}

/// Text XML 1.0 can carry, escaped (quotes too in an attribute).
fn xml_text(out: &mut String, text: &str, attr: bool) {
    for c in text.chars() {
        match c {
            '\u{0}'..='\u{8}'
            | '\u{b}'
            | '\u{c}'
            | '\u{e}'..='\u{1f}'
            | '\u{fffe}'
            | '\u{ffff}' => {}
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' if attr => out.push_str("&quot;"),
            c => out.push(c),
        }
    }
}

fn js_space(c: char) -> bool {
    c == '\u{feff}' || (c.is_whitespace() && c != '\u{85}')
}

fn string_cell(out: &mut String, col: &str, line: u64, text: &str, style: &str) {
    // At most 32,767 UTF-16 units.
    let mut units = 0;
    let mut end = text.len();
    for (at, c) in text.char_indices() {
        units += c.len_utf16();
        if units > MAX_CELL_TEXT {
            end = at;
            break;
        }
    }
    let clipped = &text[..end];
    let preserve =
        clipped.starts_with(js_space) || clipped.ends_with(js_space) || clipped.contains('\n');
    let _ = write!(out, "<c r=\"{col}{line}\"{style} t=\"inlineStr\"><is><t");
    if preserve {
        out.push_str(" xml:space=\"preserve\"");
    }
    out.push('>');
    xml_text(out, clipped, false);
    out.push_str("</t></is></c>");
}

fn value_cell(out: &mut String, col: &str, line: u64, value: Cell<'_>, numeric: bool) {
    match value {
        Cell::Int(v) if (-MAX_SAFE_INTEGER..=MAX_SAFE_INTEGER).contains(&v) || numeric => {
            let _ = write!(out, "<c r=\"{col}{line}\"><v>{v}</v></c>");
        }
        Cell::Int(v) => string_cell(out, col, line, &v.to_string(), ""),
        Cell::Float(v) if v.is_finite() => {
            let _ = write!(out, "<c r=\"{col}{line}\"><v>");
            js_number(out, v);
            out.push_str("</v></c>");
        }
        Cell::Float(v) => string_cell(out, col, line, non_finite_text(v), ""),
        Cell::Text(text) => {
            let trimmed = js_trim(text);
            if numeric && is_numeric_text(trimmed) {
                let number = trimmed.strip_prefix('+').unwrap_or(trimmed);
                let _ = write!(out, "<c r=\"{col}{line}\"><v>{number}</v></c>");
            } else {
                string_cell(out, col, line, text, "");
            }
        }
        Cell::Null => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;
    use tablepeek_engine::Engine;

    async fn rows(sql: &str) -> QueryData {
        let engine = Engine::open_demo(1).unwrap();
        engine.query(sql, usize::MAX).await.unwrap()
    }

    fn spec(dir: &Path, name: &str, format: Format) -> ExportSpec {
        ExportSpec {
            path: dir.join(name),
            overwrite: false,
            format,
            gzip: false,
            zip: false,
            csv: CsvOptions::default(),
            dialect: None,
        }
    }

    fn item<'a>(columns: &'a [ColumnSpec]) -> ItemSpec<'a> {
        ItemSpec {
            entry: "orders",
            target: "`orders`",
            columns,
            single_row: false,
            native: false,
        }
    }

    fn temp_dir(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("tablepeek-export-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn export(spec: ExportSpec, columns: &[ColumnSpec], batches: &[&QueryData]) -> Vec<u8> {
        let path = spec.path.clone();
        let mut export = Export::create(spec).unwrap();
        export.begin_item(item(columns)).unwrap();
        for batch in batches {
            export.write_batch(batch).unwrap();
        }
        export.end_item().unwrap();
        let size = export.finish().unwrap();
        let bytes = std::fs::read(&path).unwrap();
        assert_eq!(size, bytes.len() as u64);
        bytes
    }

    fn numeric(name: &str) -> ColumnSpec {
        ColumnSpec {
            name: name.into(),
            quoted: None,
            numeric: true,
            binary: false,
            declared: None,
        }
    }

    /// An SQL item's INSERTs as a Postgres file holds them.
    fn inserts(single_row: bool, batches: &[&QueryData]) -> String {
        // A folder of its own per call: tests run at once.
        static CALLS: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
        let call = CALLS.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        let dir = temp_dir(&format!("inserts-{call}"));
        let mut s = spec(&dir, "t.sql", Format::Sql);
        s.dialect = Some(Dialect::Postgres);
        let path = s.path.clone();
        let mut export = Export::create(s).unwrap();
        export
            .begin_item(ItemSpec {
                single_row,
                target: "\"t\"",
                ..item(&[])
            })
            .unwrap();
        for batch in batches {
            export.write_batch(batch).unwrap();
        }
        export.end_item().unwrap();
        export.finish().unwrap();
        let text = std::fs::read_to_string(&path).unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
        text
    }

    fn series(from: usize, to: usize) -> String {
        format!(
            "WITH RECURSIVE s(n) AS (SELECT {from} UNION ALL SELECT n + 1 FROM s WHERE n < {to}) \
             SELECT n AS a, 'v' || n AS b FROM s"
        )
    }

    #[tokio::test]
    async fn statements_chunk_by_a_thousand_rows_across_batches() {
        let two = rows("SELECT 1 AS a, 'x' AS b UNION ALL SELECT 2.5, NULL").await;
        assert_eq!(
            inserts(false, &[&two]),
            "INSERT INTO \"t\" (\"a\", \"b\") VALUES\n  (1, 'x'),\n  (2.5, NULL);\n"
        );
        assert_eq!(
            inserts(true, &[&two]),
            "INSERT INTO \"t\" (\"a\", \"b\") VALUES\n  (1, 'x');\n\
             INSERT INTO \"t\" (\"a\", \"b\") VALUES\n  (2.5, NULL);\n"
        );

        let thousand = inserts(false, &[&rows(&series(1, 1000)).await]);
        assert_eq!(thousand.matches("INSERT INTO").count(), 1);
        assert!(thousand.ends_with("  (1000, 'v1000');\n"));

        // A statement goes on into the next batch and closes at its 1000th row.
        let first = rows(&series(1, 600)).await;
        let second = rows(&series(601, 1001)).await;
        let more = inserts(false, &[&first, &second]);
        assert_eq!(more.matches("INSERT INTO").count(), 2);
        assert!(more.contains("  (600, 'v600'),\n  (601, 'v601'),"));
        assert!(more.contains(
            "  (1000, 'v1000');\nINSERT INTO \"t\" (\"a\", \"b\") VALUES\n  (1001, 'v1001');\n"
        ));

        let none = rows("SELECT 1 AS a, 2 AS b WHERE 0").await;
        assert_eq!(inserts(false, &[&none]), "");
    }

    #[tokio::test]
    async fn statements_close_once_their_text_passes_a_megabyte() {
        // Five rows of 600,000 characters: two to a statement, so none is
        // much over INSERT_BYTES and a restore's packet stays small.
        let big = rows(&format!(
            "SELECT a, replace(hex(zeroblob(300000)), '0', 'x') AS b FROM ({})",
            series(1, 5)
        ))
        .await;
        let text = inserts(false, &[&big]);
        let statements: Vec<&str> = text.split_inclusive(";\n").collect();
        assert_eq!(statements.len(), 3);
        assert_eq!(statements[0].matches("\n  (").count(), 2);
        assert_eq!(statements[2].matches("\n  (").count(), 1);
        assert!(statements.iter().all(|s| s.len() < INSERT_BYTES + 700_000));
    }

    #[tokio::test]
    async fn csv_quotes_decimal_comma_null_word_bom_and_one_header() {
        let dir = temp_dir("csv");
        let data = rows(
            "SELECT 1.5 AS a, 'x;\"y' AS b, NULL AS c, '2.50' AS d \
             UNION ALL SELECT 2, 'line\nbreak', 3, 'abc'",
        )
        .await;
        let mut s = spec(&dir, "a.csv", Format::Csv);
        s.csv.delimiter = ";".into();
        s.csv.decimal = ",".into();
        s.csv.null_as_empty = false;
        s.csv.bom = true;
        let bytes = export(s, &[], &[&data, &data]);
        let text = String::from_utf8(bytes).unwrap();
        let record = "1,5;\"x;\"\"y\";NULL;2.50\r\n2;\"line\nbreak\";3;abc\r\n";
        assert_eq!(text, format!("\u{feff}a;b;c;d\r\n{record}{record}"));

        // A numeric-flagged text column takes the decimal comma; only listed columns, in order.
        let mut s = spec(&dir, "b.csv", Format::Csv);
        s.csv.decimal = ",".into();
        s.csv.line_break_as_space = true;
        let text = String::from_utf8(export(s, &[numeric("d"), numeric("b")], &[&data])).unwrap();
        assert_eq!(text, "d,b\r\n\"2,50\",\"x;\"\"y\"\r\nabc,line break\r\n");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[tokio::test]
    async fn json_text_for_zero_one_and_two_rows() {
        let dir = temp_dir("json");
        let none = rows("SELECT 1 AS a WHERE 0").await;
        assert_eq!(
            export(spec(&dir, "0.json", Format::Json), &[], &[&none]),
            b"[]"
        );

        let one = rows("SELECT 9007199254740993 AS big, 1.5 AS f, 'q\"\n' AS t, NULL AS n").await;
        assert_eq!(
            String::from_utf8(export(spec(&dir, "1.json", Format::Json), &[], &[&one])).unwrap(),
            "[\n  {\n    \"big\": \"9007199254740993\",\n    \"f\": 1.5,\n    \"t\": \"q\\\"\\n\",\n    \"n\": null\n  }\n]"
        );

        let two = rows("SELECT 1 AS a, 2 AS b UNION ALL SELECT 3, 4").await;
        assert_eq!(
            String::from_utf8(export(spec(&dir, "2.json", Format::Json), &[], &[&two])).unwrap(),
            "[\n  {\n    \"a\": 1,\n    \"b\": 2\n  },\n  {\n    \"a\": 3,\n    \"b\": 4\n  }\n]"
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn json_rows_as_javascript_writes_them() {
        let mut out = String::new();
        let keys = json_keys(&["x", "1", "x", "0"]);
        let cells = [
            Cell::Float(f64::NAN),
            Cell::Int(-5),
            Cell::Int(7),
            Cell::Float(1e21),
        ];
        json_row(&mut out, &keys, |c| cells[c]);
        assert_eq!(
            out,
            "{\n    \"0\": 1e+21,\n    \"1\": -5,\n    \"x\": 7\n  }"
        );
        out.clear();
        json_row(&mut out, &[], |c| cells[c]);
        assert_eq!(out, "{}");
    }

    #[tokio::test]
    async fn sql_inserts_for_mysql() {
        let dir = temp_dir("sql");
        let data = rows("SELECT 1 AS id, 'it''s' AS name UNION ALL SELECT 2, NULL").await;
        let mut s = spec(&dir, "a.sql", Format::Sql);
        s.dialect = Some(Dialect::MySql);
        let path = s.path.clone();
        let mut export = Export::create(s).unwrap();
        export.write_text("-- head\n").unwrap();
        export.begin_item(item(&[])).unwrap();
        export.write_batch(&data).unwrap();
        export.write_batch(&data).unwrap();
        // The item's after text, before end_item as the Contract orders it.
        export.write_text("-- end\n").unwrap();
        export.end_item().unwrap();
        export.finish().unwrap();
        assert_eq!(
            std::fs::read_to_string(&path).unwrap(),
            "-- head\nINSERT INTO `orders` (`id`, `name`) VALUES\n  (1, 'it''s'),\n  (2, NULL),\n  (1, 'it''s'),\n  (2, NULL);\n-- end\n"
        );
        assert_eq!(quote_ident(Dialect::Mssql, "a]b"), "[a]]b]");
        assert_eq!(quote_ident(Dialect::Postgres, "a\"b"), "\"a\"\"b\"");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[tokio::test]
    async fn xlsx_sheet_has_bold_header_and_typed_number() {
        let dir = temp_dir("xlsx");
        let data = rows("SELECT 42 AS n, 'a<b' AS t").await;
        let bytes = export(spec(&dir, "a.xlsx", Format::Xlsx), &[], &[&data]);
        let mut archive = zip::ZipArchive::new(io::Cursor::new(bytes)).unwrap();
        let mut sheet = String::new();
        archive
            .by_name("xl/worksheets/sheet1.xml")
            .unwrap()
            .read_to_string(&mut sheet)
            .unwrap();
        assert!(sheet.contains("<cols><col min=\"1\" max=\"1\" width=\"8\" customWidth=\"1\"/>"));
        assert!(sheet
            .contains("<row r=\"1\"><c r=\"A1\" s=\"1\" t=\"inlineStr\"><is><t>n</t></is></c>"));
        assert!(sheet.contains(
            "<row r=\"2\"><c r=\"A2\"><v>42</v></c><c r=\"B2\" t=\"inlineStr\"><is><t>a&lt;b</t></is></c></row>"
        ));
        assert!(sheet.ends_with("</sheetData></worksheet>"));
        let mut workbook = String::new();
        archive
            .by_name("xl/workbook.xml")
            .unwrap()
            .read_to_string(&mut workbook)
            .unwrap();
        assert!(workbook.contains("<sheet name=\"orders\" sheetId=\"1\" r:id=\"rId1\"/>"));
        assert_eq!(xlsx_sheet_name("a/b:c", 2), "a_b_c (3)");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn part_file_lifecycle() {
        let dir = temp_dir("part");
        let path = dir.join("a.csv");
        let part = dir.join("a.csv.part");

        // Dropped unfinished: no part file, no target.
        let mut file = PartFile::create(&path, false).unwrap();
        file.write_all(b"half").unwrap();
        drop(file);
        assert!(!part.exists() && !path.exists());

        std::fs::write(&path, "old").unwrap();
        assert!(matches!(
            PartFile::create(&path, false),
            Err(ExportError::Exists(_))
        ));
        // Unfinished overwrite leaves the old file alone.
        let mut file = PartFile::create(&path, true).unwrap();
        file.write_all(b"new").unwrap();
        drop(file);
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "old");

        let mut file = PartFile::create(&path, true).unwrap();
        file.write_all(b"new").unwrap();
        assert_eq!(file.finish().unwrap(), 3);
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "new");
        assert!(!part.exists());

        assert!(matches!(
            PartFile::create(Path::new("rel.csv"), false),
            Err(ExportError::Invalid(_))
        ));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
