import re
from html import escape
from io import BytesIO
from urllib.parse import urlsplit

import nh3
from bs4 import BeautifulSoup, NavigableString, Tag
from django.urls import Resolver404, resolve, reverse
from PIL import Image, ImageOps, UnidentifiedImageError
from rest_framework.exceptions import ValidationError

from plane.utils.media_library import manifest_path, read_manifest, resolve_artifact_metadata


IMAGE_LIMIT = 6 * 1024 * 1024
IMAGE_OUTPUT_LIMIT = 2 * 1024 * 1024
VIDEO_FORMATS = {"mp4", "m3u8", "mov", "webm", "m4v"}
PLAY_DIAGRAM_WIDTH = "760px"
STEP_DIAGRAM_WIDTH = "560px"
_PIXEL_WIDTH = re.compile(r"([0-9]{1,4}(?:\.[0-9]{1,16})?)(?:px)?")
_COLUMN_WIDTHS = re.compile(r"[0-9]{1,4}(?:,[0-9]{1,4}){0,99}")
_PLAY_TABLE_WIDTHS = {
    "Key facts": (180, 470),
    "Who does what": (120, 380, 200),
    "Options and counters": (235, 415),
}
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


def film_artifacts(project, clips):
    manifests = {}
    for clip in clips:
        package, artifact_id = clip["package_id"], clip["artifact_id"]
        if package not in manifests:
            try:
                manifests[package] = read_manifest(manifest_path(str(project.pk), package))
            except (OSError, ValueError, ValidationError):
                manifests[package] = {}
        manifest = manifests[package]
        artifact = next(
            (
                item
                for item in manifest.get("artifacts", [])
                if isinstance(item, dict)
                and item.get("name") == artifact_id
                and str(item.get("format", "")).casefold().lstrip(".") in VIDEO_FORMATS
            ),
            None,
        )
        yield clip, artifact, manifest


def resolve_film(project, clips):
    links = []
    for clip, artifact, _ in film_artifacts(project, clips):
        if artifact is None:
            raise ValidationError(
                {"film": "A selected clip is no longer available in this Program. Remove it and retry."}
            )
        path = reverse(
            "media-library-artifact-file",
            kwargs={
                "slug": project.workspace.slug,
                "project_id": project.id,
                **clip,
            },
        )
        links.append((str(artifact.get("title") or clip["artifact_id"])[:255], path))
    return links


def film_reference(project, href):
    if not href.startswith("/api/workspaces/"):
        return None
    try:
        route = resolve(href)
    except Resolver404:
        return None
    if route.url_name != "media-library-artifact-file":
        return None
    ids = route.kwargs
    if ids["slug"] != project.workspace.slug or str(ids["project_id"]) != str(project.id):
        return None
    return ids["package_id"], ids["artifact_id"]


def separate_film(project, document):
    """Lift the generated film lists without removing custom text or lists."""
    blocks, titles = [], {}
    for heading in document.find_all("h2", recursive=False):
        if heading.get_text(strip=True) != "Film":
            continue
        clips = heading.find_next_sibling()
        if not clips or clips.name != "ul":
            continue
        rows = clips.find_all("li", recursive=False)
        if not rows or len(rows) != len(clips.find_all("li")):
            continue
        references = {}
        for row in rows:
            links = row.find_all("a", href=True)
            if (
                len(links) != 1
                or links[0].get_text(strip=True) != row.get_text(strip=True)
                or row.find(["img", "hr", "br"])
            ):
                break
            reference = film_reference(project, links[0]["href"])
            if not reference:
                break
            references[reference] = links[0].get_text(strip=True)[:255]
        else:
            blocks.extend((heading.extract(), clips.extract()))
            titles.update(references)
    return "".join(map(str, blocks)), titles


def set_play_document_defaults(document):
    for image in document.find_all("img"):
        src = image.get("src", "")
        is_step = "?step=" in src or image.get("alt") == "Sequence step diagram"
        image.attrs.setdefault("width", STEP_DIAGRAM_WIDTH if is_step else PLAY_DIAGRAM_WIDTH)

    for heading in document.find_all("h2", recursive=False):
        widths = _PLAY_TABLE_WIDTHS.get(heading.get_text(strip=True))
        table = heading.find_next_sibling()
        if not widths or not table or table.name != "table":
            continue
        for row in table.find_all("tr"):
            cells = row.find_all(["th", "td"], recursive=False)
            if len(cells) != len(widths):
                continue
            for cell, width in zip(cells, widths, strict=True):
                cell.attrs.setdefault("colwidth", str(width))


def film_description(artifact, metadata):
    for value in (artifact.get("description"), metadata.get("description")):
        if not isinstance(value, str) or not value.strip():
            continue
        document = BeautifulSoup(value, "html.parser")
        for block in document.find_all(["br", "div", *_BLOCKS, *_HEADINGS]):
            block.insert_after(" ")
        text = " ".join(document.get_text().split())
        if text and text != "File uploaded to the Media Library.":
            return text[:500].rstrip()
    return ""


def saved_play_document(project, html):
    document = BeautifulSoup(html, "html.parser")
    refs = {}
    for link in document.find_all("a", href=True):
        reference = film_reference(project, link["href"])
        if reference:
            refs[reference] = None
            if len(refs) == 12:
                break
    _, titles = separate_film(project, document)
    set_play_document_defaults(document)
    clips = ({"package_id": package, "artifact_id": artifact_id} for package, artifact_id in refs | titles)
    film, cards = [], {}
    for clip, artifact, manifest in film_artifacts(project, clips):
        key = clip["package_id"], clip["artifact_id"]
        title = str((artifact or {}).get("title") or titles.get(key) or clip["artifact_id"])[:255]
        item = {**clip, "title": title}
        if artifact and key in refs:
            film.append(item)
        if key not in titles:
            continue
        if not artifact:
            cards[key] = {**item, "available": False}
            continue
        metadata = resolve_artifact_metadata(artifact, manifest.get("metadata"))
        thumbnail = next(
            (
                row.get("name")
                for row in manifest.get("artifacts", [])
                if isinstance(row, dict) and row.get("format") == "thumbnail" and row.get("link") == clip["artifact_id"]
            ),
            None,
        )
        path = str(artifact.get("path") or "")
        format_value = str(artifact.get("format", "")).casefold().lstrip(".")
        # Use served Media Library sources; local disk paths are not browser URLs.
        playback_source = (
            path
            if path.startswith(("https://", "http://")) or re.match(r"^/(?:(?:sports/)?api/)?blobs/media/", path)
            else None
        )
        cards[key] = {
            **item,
            "available": True,
            "thumbnail_id": thumbnail,
            "description": film_description(artifact, metadata),
            "duration": next(
                (
                    metadata[k]
                    for k in ("duration_seconds", "duration", "duration_sec", "durationSec")
                    if isinstance(metadata.get(k), (float, int, str)) and metadata[k] != ""
                ),
                None,
            ),
            "format": format_value,
            "playback_source": playback_source,
        }
    return {
        "editor_html": str(document),
        "film": film,
        "film_cards": [cards[key] for key in titles],
    }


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
        if name == "width":
            match = _PIXEL_WIDTH.fullmatch(value)
            width = round(float(match[1])) if match else 0
            if not 1 <= width <= 2000:
                return None
            return f"{width}px"
        if name == "colwidth":
            if not _COLUMN_WIDTHS.fullmatch(value) or any(int(part) > 2000 for part in value.split(",")):
                return None
            return value
        if name in {"colspan", "rowspan"}:
            return str(int(value)) if re.fullmatch(r"[0-9]{1,3}", value) and 1 <= int(value) <= 100 else None
        if tag == "a" and name == "href":
            try:
                target = urlsplit(value)
            except ValueError:
                return None
            if target.scheme in {"http", "https"} and target.netloc:
                return value
            if target.scheme or target.netloc or not value.startswith("/") or value.startswith("//"):
                return None
        return value

    html = nh3.clean(
        html,
        tags=_TAGS,
        attributes={
            "img": {"src", "alt", "width"},
            "a": {"href"},
            "ol": {"start"},
            "td": {"colwidth", "colspan", "rowspan"},
            "th": {"colwidth", "colspan", "rowspan"},
        },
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
                        "attrs": {
                            "src": element["src"],
                            "alt": element.get("alt", "Play diagram"),
                            **({"width": element["width"]} if element.has_attr("width") else {}),
                        },
                    }
                elif tag in {"br", "hr"}:
                    yield {"type": "hardBreak" if tag == "br" else "horizontalRule"}
                elif tag in {"tbody", "thead", "tfoot"}:
                    yield from nodes(element.children, marks)
                elif tag in _BLOCKS:
                    block = {"type": _BLOCKS[tag], "content": list(nodes(element.children, marks, tag in {"p", "pre"}))}
                    if tag in {"td", "th"}:
                        cell = {key: int(element[key]) for key in ("colspan", "rowspan") if element.has_attr(key)}
                        if element.has_attr("colwidth"):
                            cell["colwidth"] = [int(width) for width in element["colwidth"].split(",")]
                        if cell:
                            block["attrs"] = cell
                    yield block

    return str(soup), {"type": "doc", "content": list(nodes(soup.children)) or [{"type": "paragraph"}]}
