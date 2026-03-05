use lol_html::{element, HtmlRewriter, Settings};

pub fn run(input: &[u8]) -> Result<Vec<u8>, String> {
    let mut output = Vec::new();

    let mut rewriter = HtmlRewriter::new(
        Settings {
            element_content_handlers: vec![
                // Remove noise elements entirely
                element!(
                    "script, style, noscript, iframe, svg, canvas, nav, header, footer, aside, form, button, input, select, textarea",
                    |el| {
                        el.remove();
                        Ok(())
                    }
                ),
                // Strip unwanted attributes from all remaining elements
                element!("*", |el| {
                    let attrs_to_remove: Vec<String> = el
                        .attributes()
                        .iter()
                        .filter_map(|attr| {
                            let name = attr.name();
                            // Keep: href on a, src+alt on img, title on any
                            let keep = match el.tag_name().as_str() {
                                "a" => name == "href" || name == "title",
                                "img" => name == "src" || name == "alt" || name == "title",
                                _ => name == "title",
                            };
                            if keep {
                                None
                            } else {
                                Some(name.to_string())
                            }
                        })
                        .collect();

                    for name in attrs_to_remove {
                        el.remove_attribute(&name);
                    }
                    Ok(())
                }),
            ],
            ..Settings::default()
        },
        |c: &[u8]| output.extend_from_slice(c),
    );

    rewriter
        .write(input)
        .map_err(|e| e.to_string())?;
    rewriter.end().map_err(|e| e.to_string())?;

    Ok(output)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn removes_nav_keeps_main() {
        let input = b"<html><body><nav>skip</nav><main><p>keep</p></main></body></html>";
        let output = run(input).unwrap();
        let text = std::str::from_utf8(&output).unwrap();
        assert!(text.contains("keep"), "should contain 'keep'");
        assert!(!text.contains("skip"), "should not contain 'skip'");
        assert!(!text.contains("<nav"), "should not contain <nav");
    }
}
