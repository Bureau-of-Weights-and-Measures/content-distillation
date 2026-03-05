pub fn run(text: &str) -> u32 {
    text.split_whitespace().count() as u32
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_words() {
        assert_eq!(run("hello world foo"), 3);
    }

    #[test]
    fn empty_string() {
        assert_eq!(run(""), 0);
    }
}
