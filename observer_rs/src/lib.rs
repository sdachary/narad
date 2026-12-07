use pyo3::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

/// Model provider configuration
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProviderConfig {
    pub name: String,
    pub api_base: String,
    pub api_key: Option<String>,
    pub models: Vec<String>,
}

/// Request to call a model
#[derive(Debug, Serialize)]
struct ModelRequest<'a> {
    model: &'a str,
    messages: Vec<Message<'a>>,
    max_tokens: u32,
    temperature: f32,
    stream: bool,
}

#[derive(Debug, Serialize)]
struct Message<'a> {
    role: &'a str,
    content: &'a str,
}

/// Response from model API
#[derive(Debug, Deserialize)]
struct ModelResponse {
    choices: Vec<Choice>,
}

#[derive(Debug, Deserialize)]
struct Choice {
    message: ResponseMessage,
}

#[derive(Debug, Deserialize)]
struct ResponseMessage {
    content: String,
}

/// Call a model via HTTP API (OpenAI-compatible)
#[pyfunction]
fn call_model(
    prompt: &str,
    model: &str,
    max_tokens: u32,
    provider: &str,
    api_base: &str,
    api_key: Option<&str>,
) -> PyResult<String> {
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|e| PyErr::new::<pyo3::exceptions::PyRuntimeError, _>(format!("Runtime error: {}", e)))?;

    rt.block_on(async {
        let client = reqwest::Client::new();
        
        let req = ModelRequest {
            model,
            messages: vec![Message {
                role: "user",
                content: prompt,
            }],
            max_tokens,
            temperature: 0.7,
            stream: false,
        };

        let mut request = client
            .post(&format!("{}/chat/completions", api_base.trim_end_matches('/')))
            .json(&req)
            .timeout(std::time::Duration::from_secs(60));

        if let Some(key) = api_key {
            request = request.header("Authorization", format!("Bearer {}", key));
        }

        let response = request.send().await.map_err(|e| {
            PyErr::new::<pyo3::exceptions::PyConnectionError, _>(format!("HTTP error: {}", e))
        })?;

        if !response.status().is_success() {
            let status = response.status();
            let text = response.text().await.unwrap_or_default();
            return Err(PyErr::new::<pyo3::exceptions::PyRuntimeError, _>(
                format!("API error {}: {}", status, text),
            ));
        }

        let model_resp: ModelResponse = response.json().await.map_err(|e| {
            PyErr::new::<pyo3::exceptions::PyValueError, _>(format!("JSON parse error: {}", e))
        })?;

        let content = model_resp
            .choices
            .first()
            .map(|c| c.message.content.clone())
            .unwrap_or_default();

        Ok(content)
    })
}

/// Get available models for a provider
#[pyfunction]
fn list_models(provider: &str, api_base: &str, api_key: Option<&str>) -> PyResult<Vec<String>> {
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|e| PyErr::new::<pyo3::exceptions::PyRuntimeError, _>(format!("Runtime error: {}", e)))?;

    rt.block_on(async {
        let client = reqwest::Client::new();
        let mut request = client
            .get(&format!("{}/models", api_base.trim_end_matches('/')))
            .timeout(std::time::Duration::from_secs(30));

        if let Some(key) = api_key {
            request = request.header("Authorization", format!("Bearer {}", key));
        }

        let response = request.send().await.map_err(|e| {
            PyErr::new::<pyo3::exceptions::PyConnectionError, _>(format!("HTTP error: {}", e))
        })?;

        if !response.status().is_success() {
            return Err(PyErr::new::<pyo3::exceptions::PyRuntimeError, _>(
                format!("API error: {}", response.status()),
            ));
        }

        let models: Vec<String> = response.json().await.map_err(|e| {
            PyErr::new::<pyo3::exceptions::PyValueError, _>(format!("JSON parse error: {}", e))
        })?;

        Ok(models)
    })
}

/// Health check for a provider
#[pyfunction]
fn health_check(provider: &str, api_base: &str) -> PyResult<bool> {
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|e| PyErr::new::<pyo3::exceptions::PyRuntimeError, _>(format!("Runtime error: {}", e)))?;

    rt.block_on(async {
        let client = reqwest::Client::new();
        let response = client
            .get(&format!("{}/health", api_base.trim_end_matches('/')))
            .timeout(std::time::Duration::from_secs(10))
            .send()
            .await;

        Ok(response.map(|r| r.status().is_success()).unwrap_or(false))
    })
}

#[pymodule]
fn observer_rs(m: &Bound<'_, PyModule>) -> PyResult<()> {
    m.add_function(wrap_pyfunction!(call_model, m)?)?;
    m.add_function(wrap_pyfunction!(list_models, m)?)?;
    m.add_function(wrap_pyfunction!(health_check, m)?)?;
    Ok(())
}