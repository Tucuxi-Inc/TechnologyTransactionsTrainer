// The addresses the app hands to the browser (open_outside): the releases page and the Public Reasoning Mapper, character for
// character, and nothing else. The page's own list (app/src/platform/desktop.ts, OUTSIDE_URLS) is the same two, and a test there
// holds this file to them. This is not the provider hosts' list, which is Task 2's and separate.

pub const RELEASES_URL: &str = "https://github.com/Tucuxi-Inc/TechnologyTransactionsTrainer/releases";
pub const MAPPER_URL: &str = "https://github.com/Tucuxi-Inc/PublicReasoningMapper";

/// True only for the two addresses, exactly.
pub fn outside_url_allowed(url: &str) -> bool {
    url == RELEASES_URL || url == MAPPER_URL
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_any_url_but_the_two() {
        assert!(outside_url_allowed(RELEASES_URL));
        assert!(outside_url_allowed(MAPPER_URL));
        for url in [
            "",
            "https://github.com/",
            "https://github.com/Tucuxi-Inc",
            "https://github.com/Tucuxi-Inc/TechnologyTransactionsTrainer",
            "https://github.com/Tucuxi-Inc/TechnologyTransactionsTrainer/releases/",
            "https://github.com/Tucuxi-Inc/TechnologyTransactionsTrainer/releases?x=1",
            "https://github.com/Tucuxi-Inc/TechnologyTransactionsTrainer/releases#latest",
            "https://github.com/Tucuxi-Inc/PublicReasoningMapper/",
            "https://github.com/Tucuxi-Inc/PublicReasoningMapper/archive/main.zip",
            "http://github.com/Tucuxi-Inc/PublicReasoningMapper",
            "HTTPS://GITHUB.COM/Tucuxi-Inc/PublicReasoningMapper",
            " https://github.com/Tucuxi-Inc/PublicReasoningMapper",
            "https://github.com.example.com/Tucuxi-Inc/PublicReasoningMapper",
            "https://example.com/",
            "file:///etc/passwd",
            "javascript:alert(1)",
            "x-apple.systempreferences:",
        ] {
            assert!(!outside_url_allowed(url), "allowed {url:?}");
        }
    }
}
