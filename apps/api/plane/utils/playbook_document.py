from html import escape
from io import BytesIO
from urllib.parse import urlsplit

import nh3
from bs4 import BeautifulSoup, NavigableString, Tag
from django.urls import Resolver404, resolve, reverse
from PIL import Image, ImageOps, UnidentifiedImageError
from rest_framework.exceptions import ValidationError

from plane.utils.media_library import manifest_path, read_manifest


IMAGE_LIMIT = 6 * 1024 * 1024
IMAGE_OUTPUT_LIMIT = 2 * 1024 * 1024
VIDEO_FORMATS = {"mp4", "m3u8", "mov", "webm", "m4v"}
_BLOCKS = {
    "p": "paragraph",
    "ul": "bulletList",
    "ol": "orderedList",
    "li": "listItem",
    "blockquote": "blockquote",
    "pre": "codeBlock",
    "table": "table",
    "tr": "tableRow",
    "th": "tableHeader",
    "td": "tableCell",
}
_MARKS = {"strong": "bold", "b": "bold", "em": "italic", "i": "italic", "s": "strike", "u": "underline", "code": "code"}
_HEADINGS = {f"h{level}" for level in range(1, 7)}
_TAGS = set(_BLOCKS) | set(_MARKS) | _HEADINGS | {"a", "br", "img", "hr", "tbody", "thead", "tfoot"}


def normalize_diagram(upload):
    if upload is None or not upload.size or upload.size > IMAGE_LIMIT:
        raise ValidationError({"image": "Choose a JPEG, PNG, or WebP image under 6 MB."})
    try:
        with Image.open(upload, formats=["JPEG", "PNG", "WEBP"]) as original:
            if original.width * original.height > 16_000_000 or getattr(original, "n_frames", 1) != 1:
                raise ValidationError({"image": "Use a single image of no more than 16 megapixels."})
            image = ImageOps.exif_transpose(original)
            image.thumbnail((2000, 2000), Image.Resampling.LANCZOS)
            output = BytesIO()
            image.convert("RGB").save(output, format="WEBP", quality=88, method=4)
            if output.tell() > IMAGE_OUTPUT_LIMIT:
                raise ValidationError({"image": "The diagram is too detailed. Crop it and try again."})
            return output.getvalue()
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError) as exc:
        raise ValidationError({"image": "The diagram must be a valid JPEG, PNG, or WebP."}) from exc


def resolve_film(project, clips, *, strict=True):
    manifests = {}
    links = []
    for clip in clips:
        package, artifact_id = clip["package_id"], clip["artifact_id"]
        if package not in manifests:
            try:
                manifests[package] = read_manifest(manifest_path(str(project.pk), package)).get("artifacts", [])
            except (OSError, ValueError):
                manifests[package] = []
        artifact = next(
            (
                item
                for item in manifests[package]
                if isinstance(item, dict)
                and item.get("name") == artifact_id
                and str(item.get("format", "")).casefold().lstrip(".") in VIDEO_FORMATS
            ),
            None,
        )
        if not artifact:
            if not strict:
                continue
            raise ValidationError(
                {"film": "A selected clip is no longer available in this Program. Remove it and retry."}
            )
        path = reverse(
            "media-library-artifact-file",
            kwargs={
                "slug": project.workspace.slug,
                "project_id": project.id,
                "package_id": package,
                "artifact_id": artifact_id,
            },
        )
        links.append((str(artifact.get("title") or artifact_id)[:255], path))
    return links


def saved_film(project, html):
    sources = {}
    for link in BeautifulSoup(html, "html.parser").find_all("a", href=True):
        href = link["href"]
        if not href.startswith("/api/workspaces/"):
            continue
        try:
            route = resolve(href)
        except Resolver404:
            continue
        if route.url_name != "media-library-artifact-file":
            continue
        ids = route.kwargs
        if ids["slug"] != project.workspace.slug or str(ids["project_id"]) != str(project.id):
            continue
        sources[href] = {"package_id": ids["package_id"], "artifact_id": ids["artifact_id"]}
        if len(sources) == 12:
            break
    return [
        {**sources[href], "title": title}
        for title, href in resolve_film(project, sources.values(), strict=False)
        if href in sources
    ]


def draft_html(content, diagram_url, positions, film, sequence_urls):
    def section(label, body):
        return f"<h2>{label}</h2>{body}" if body else ""

    def items(values, list_tag="ul"):
        lines = "".join(f"<li><p>{escape(value)}</p></li>" for value in values if value)
        return f"<{list_tag}>{lines}</{list_tag}>" if lines else ""

    def table(headers, rows):
        if not rows:
            return ""
        head = "".join(f"<th><p>{escape(value)}</p></th>" for value in headers)
        body = "".join("<tr>" + "".join(f"<td><p>{escape(value)}</p></td>" for value in row) + "</tr>" for row in rows)
        return f"<table><tbody><tr>{head}</tr>{body}</tbody></table>"

    basics = content["basics"]
    facts = table(
        ("Detail", "Instructions"),
        [
            (label, basics[key])
            for key, label in (("call", "Call"), ("hand_signal", "Hand signal"), ("entry", "Entry"))
            if basics.get(key)
        ],
    )
    assignments = table(
        ("Position", "Job", "Key point"),
        [
            (positions.get(row["position"], row["position"]), row["job"], row.get("key_point", ""))
            for row in content["assignments"]
            if not row.get("not_in_play")
        ],
    )
    counters = table(
        ("If they", "We"),
        [(row["if_they"], row["we"]) for row in content.get("counters", []) if row.get("if_they") and row.get("we")],
    )
    clips = "".join(f'<li><p><a href="{escape(path)}">{escape(title)}</a></p></li>' for title, path in film)
    caption = content.get("diagram_caption", "")
    steps = []
    for step in content.get("sequence", []):
        text = step if isinstance(step, str) else step["text"]
        if text:
            src = sequence_urls.get(step["id"]) if isinstance(step, dict) else None
            image = f'<img src="{escape(src)}" alt="Sequence step diagram">' if src else ""
            steps.append(f"<li><p>{escape(text)}</p>{image}</li>")
    return (
        section("Key facts", facts)
        + section("Diagram", f'<img src="{escape(diagram_url)}" alt="Play diagram">')
        + (f"<p>{escape(caption)}</p>" if caption else "")
        + section("Sequence", f"<ol>{''.join(steps)}</ol>" if steps else "")
        + section("Who does what", assignments)
        + section("Options and counters", counters)
        + section("Coaching points", items(content.get("coaching_points", [])))
        + section("Use it when", items(content.get("use_when", [])))
        + section("Film", f"<ul>{clips}</ul>" if clips else "")
    )


def play_document(html, diagram_urls):
    def attribute(tag, name, value):
        if tag == "img" and name == "src" and value not in diagram_urls:
            return None
        if tag == "a" and name == "href":
            try:
                target = urlsplit(value)
            except ValueError:
                return None
            if target.scheme or target.netloc or not target.path.startswith("/api/"):
                return None
        return value

    html = nh3.clean(
        html,
        tags=_TAGS,
        attributes={"img": {"src", "alt"}, "a": {"href"}, "ol": {"start"}},
        attribute_filter=attribute,
        url_schemes={"https", "http"},
    )
    soup = BeautifulSoup(html, "html.parser")
    for image in soup.find_all("img"):
        if image.get("src") not in diagram_urls:
            image.decompose()

    def nodes(elements, marks=(), inline=False):
        for element in elements:
            if isinstance(element, NavigableString):
                if element.strip() or (inline and element):
                    yield {"type": "text", "text": str(element), **({"marks": list(marks)} if marks else {})}
            elif isinstance(element, Tag):
                tag = element.name
                if tag in _MARKS or tag == "a":
                    mark = (
                        {"type": _MARKS[tag]}
                        if tag != "a"
                        else {"type": "link", "attrs": {"href": element.get("href")}}
                    )
                    yield from nodes(
                        element.children, (*marks, mark) if tag != "a" or element.get("href") else marks, True
                    )
                elif tag in _HEADINGS:
                    yield {
                        "type": "heading",
                        "attrs": {"level": int(tag[1])},
                        "content": list(nodes(element.children, marks, True)),
                    }
                elif tag == "img":
                    yield {
                        "type": "image",
                        "attrs": {"src": element["src"], "alt": element.get("alt", "Play diagram")},
                    }
                elif tag in {"br", "hr"}:
                    yield {"type": "hardBreak" if tag == "br" else "horizontalRule"}
                elif tag in {"tbody", "thead", "tfoot"}:
                    yield from nodes(element.children, marks)
                elif tag in _BLOCKS:
                    yield {"type": _BLOCKS[tag], "content": list(nodes(element.children, marks, tag in {"p", "pre"}))}

    return str(soup), {"type": "doc", "content": list(nodes(soup.children)) or [{"type": "paragraph"}]}
