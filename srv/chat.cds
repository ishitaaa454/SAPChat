// srv/chat.cds
// srv/chat.cds

// ----- Types: standard viz payload contract -----
type VizPayload {
  viz_id       : String;      // stable id or hash (client-safe)
  viz_kind     : String;      // "chart" | "table"
  title        : String;      // human-friendly name
  viz_spec     : String;      // chart spec JSON (if chart)
  table_schema : String;      // table schema JSON (if table)
  data_rows    : String;      // compact JSON array used to render
  thumb_b64    : String;      // optional tiny preview
  saveable     : Boolean;     // enables "Add to Dashboard"
}

type VizMeta {
  viz_hash     : String;      // server-computed dedupe hash
  createdAt    : Timestamp;   // server timestamp
}

// Backward-compatible envelope for Ask()
type ChatReply {
  // --- human + dev hints ---
  reply     : String;         // LLM/chat message
  sql       : String;         // generated SQL (if any)

  // --- legacy fields (kept for compatibility) ---
  rows      : String;         // legacy serialized rows
  viz_spec  : String;         // legacy chart spec JSON
  chart_b64 : String;         // legacy base64 PNG

  // --- new structured payload ---
  viz       : VizPayload;     // canonical visualization payload
  meta      : VizMeta;        // server-side metadata
}

// ----- Service -----
service ChatService @(path:'/chat') {
  action Ask(message : String) returns ChatReply;
}

