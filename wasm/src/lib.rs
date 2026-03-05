mod markdown;
mod normalize;
mod tokens;

use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn normalize_html(input: &[u8]) -> Result<Vec<u8>, JsValue> {
    normalize::run(input).map_err(|e| JsValue::from_str(&e))
}

#[wasm_bindgen]
pub fn to_markdown(input: &[u8]) -> Result<String, JsValue> {
    markdown::run(input).map_err(|e| JsValue::from_str(&e))
}

#[wasm_bindgen]
pub fn count_tokens(text: &str) -> u32 {
    tokens::run(text)
}

#[wasm_bindgen]
pub fn transform(input: &[u8]) -> Result<JsValue, JsValue> {
    let start = js_sys::Date::now();

    let cleaned = normalize::run(input).map_err(|e| JsValue::from_str(&e))?;
    let output = markdown::run(&cleaned).map_err(|e| JsValue::from_str(&e))?;
    let token_count = tokens::run(&output);

    let latency_ms = js_sys::Date::now() - start;

    let result = serde_json::json!({
        "output": output,
        "token_count": token_count,
        "actions": 0,
        "latency_ms": latency_ms,
    });

    serde_json::to_string(&result)
        .map(|s| JsValue::from_str(&s))
        .map_err(|e| JsValue::from_str(&e.to_string()))
}
