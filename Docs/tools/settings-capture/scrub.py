"""Remove secrets from captured DOM before it touches disk: every <input> value that looks like a key or token is emptied."""
import re


def scrub(html: str) -> str:
    def one(m):
        tag = m.group(0)
        if re.search(r'type="password"', tag) or re.search(r'value="[A-Za-z0-9_\-]{24,}"', tag) or re.search(r'(?i)api|key|token', tag):
            return re.sub(r'value="[^"]*"', 'value=""', tag)
        return tag
    return re.sub(r'<input[^>]*>', one, html)
