pub fn run(input: &[u8]) -> Result<String, String> {
    let html = std::str::from_utf8(input).map_err(|e| e.to_string())?;
    htmd::convert(html).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_heading_and_paragraph() {
        let input = b"<h1>Hello</h1><p>World</p>";
        let output = run(input).unwrap();
        assert!(output.contains("# Hello"), "should contain '# Hello'");
        assert!(output.contains("World"), "should contain 'World'");
    }
}
