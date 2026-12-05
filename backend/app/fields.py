"""Request fields shared by the tools."""

from __future__ import annotations

import re
from typing import Annotated

from pydantic import BeforeValidator

TITLE_MAX = 200


def shorten(value: object, limit: int = TITLE_MAX) -> str | None:
    """A title as sent by the page: whitespace tidied and cut to `limit` characters on a word boundary.

    Titles come from wherever the video came from. A Facebook or Instagram post's "title" is its whole caption,
    often hundreds of characters with line breaks and emojis, so a long title is shortened, never refused."""
    if value is None:
        return None
    text = re.sub(r"\s+", " ", str(value)).strip()
    if not text:
        return None
    if len(text) <= limit:
        return text
    cut = text[: limit - 1]
    space = cut.rfind(" ")
    if space >= limit * 0.6:
        cut = cut[:space]
    return cut.rstrip(" ,.;:-–—|") + "…"


Title = Annotated[str | None, BeforeValidator(shorten)]
FileName = Annotated[str, BeforeValidator(lambda v: shorten(v, 300) or "video")]
