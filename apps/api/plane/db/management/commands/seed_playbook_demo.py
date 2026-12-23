from io import BytesIO
from math import atan2, cos, pi, sin
from uuid import UUID

from django.conf import settings
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from PIL import Image, ImageDraw, ImageFont

from plane.app.views.playbook_pages import create_play_from_draft
from plane.db.models import PlaybookDiagram, PlaybookDraft, PlaybookEntry, Project, User
from plane.utils.playbook import can_author_playbook_drafts, playbook_form_config
from plane.utils.playbook_document import normalize_diagram


# Original, synthetic examples. They do not require customer diagrams or footage.
PLAYS = (
    (
        "Horns Flare",
        "offense",
        "Sets",
        "Both fists up",
        ("Enter to the right elbow", "Screen away for the guard", "Skip to the wing if the defender helps"),
        (
            "Pass to 5, then flare",
            "Hold weak-side width",
            "Show for the skip",
            "Set the flare screen",
            "Catch at the elbow",
        ),
        ((400, 300), (110, 175), (690, 175), (315, 215), (485, 215)),
        ((1, (485, 215)), (4, (340, 245)), (1, (150, 155)), (5, (690, 175))),
    ),
    (
        "Baseline Box Slip",
        "special-situations",
        "",
        "Cross wrists",
        ("Start in a box", "Sell the first screen", "Slip to the rim for the inbound pass"),
        (
            "Inbound from the baseline",
            "Stay wide for the safety pass",
            "Cut to the corner",
            "Slip the screen",
            "Screen across",
        ),
        ((170, 33), (560, 260), (265, 200), (535, 150), (265, 150)),
        ((5, (490, 150)), (4, (400, 92)), (3, (125, 100))),
    ),
    (
        "Middle Flash Press Break",
        "offense",
        "Sets",
        "Flat hand across chest",
        ("Make the first short pass", "Flash across the middle", "Reverse the ball if the middle closes"),
        (
            "Inbound, then trail",
            "Catch on the strong side",
            "Flash across the middle",
            "Stay wide on the far side",
            "Hold the middle outlet",
        ),
        ((150, 33), (160, 120), (320, 255), (650, 295), (560, 185)),
        ((1, (160, 120)), (3, (405, 165)), (2, (405, 165))),
    ),
    (
        "Shell: Help and Recover",
        "defense",
        "",
        "Point to the paint",
        ("Identify the ball and your player", "Stunt on penetration", "Recover on the kick-out"),
        (
            "Contain the ball",
            "Close to the wing",
            "Show early help",
            "Protect the weak-side block",
            "Call the rotation",
        ),
        ((400, 285), (180, 200), (635, 205), (505, 118), (400, 145)),
        ((3, (530, 195)), (4, (430, 115)), (3, (635, 205))),
    ),
)


def make_diagram(name, positions, moves):
    image = Image.new("RGB", (800, 420), "#f2f7f3")
    draw = ImageDraw.Draw(image)
    ink, route = "#173742", "#007358"
    draw.text((25, 9), name, fill=ink, font=ImageFont.load_default(size=21))
    draw.rectangle((25, 42, 775, 372), outline=ink, width=3)
    draw.rectangle((315, 42, 485, 193), outline=ink, width=3)
    draw.arc((315, 119, 485, 267), 0, 180, fill=ink, width=3)
    draw.ellipse((388, 59, 412, 83), outline=ink, width=3)
    latest = dict(enumerate(positions, 1))
    for player, end in moves:
        start = latest[player]
        angle = atan2(end[1] - start[1], end[0] - start[0])
        tip = [
            end,
            *((end[0] - 18 * cos(angle + delta), end[1] - 18 * sin(angle + delta)) for delta in (-pi / 6, pi / 6)),
        ]
        draw.line((start, end), fill=route, width=4)
        draw.polygon(tip, fill=route)
        latest[player] = end
    for player, (x, y) in enumerate(positions, 1):
        draw.ellipse((x - 14, y - 14, x + 14, y + 14), fill=ink)
        draw.text((x, y), str(player), anchor="mm", font=ImageFont.load_default(size=15), fill="white")
    draw.text((25, 383), "Synthetic coaching example", fill=ink, font=ImageFont.load_default(size=15))
    data = BytesIO()
    image.save(data, format="PNG")
    return normalize_diagram(SimpleUploadedFile("demo.png", data.getvalue(), content_type="image/png"))


class Command(BaseCommand):
    help = "Preview or seed four original, synthetic plays into a local Basketball Program."

    def add_arguments(self, parser):
        parser.add_argument("--workspace", required=True)
        parser.add_argument("--program", type=UUID, required=True)
        parser.add_argument("--coach", required=True)
        parser.add_argument("--apply", action="store_true")
        parser.add_argument("--leave-fourth", action="store_true", help="Leave the defensive play for live creation.")

    @transaction.atomic
    def handle(self, *, workspace, program, coach, apply, leave_fourth, **options):
        if settings.SETTINGS_MODULE not in {"plane.settings.local", "plane.settings.test"}:
            raise CommandError("Demo seeding is limited to local and test Django settings.")
        project = Project.objects.select_for_update().filter(pk=program, workspace__slug=workspace).first()
        user = User.objects.filter(email__iexact=coach, is_active=True).first()
        if not project or not user or not can_author_playbook_drafts(user, project):
            raise CommandError("Use an existing local Program and a staff account with Playbook access.")
        if playbook_form_config(project.sport)["preset"] != "basketball":
            raise CommandError("Use a Basketball Program for these examples.")
        for name, unit, category, signal, sequence, jobs, positions, moves in PLAYS[:3] if leave_fourth else PLAYS:
            if PlaybookEntry.objects.filter(project=project, page__name=name).exists():
                self.stdout.write(f"Skipped existing: {name}")
                continue
            if not apply:
                self.stdout.write(f"Would create: {name}")
                continue
            draft = PlaybookDraft.objects.create(
                project=project,
                author=user,
                content={
                    "basics": {"name": name, "unit": unit, "category": category, "call": name, "hand_signal": signal},
                    "assignments": [{"position": str(i), "job": job} for i, job in enumerate(jobs, 1)],
                    "diagram_caption": "Original synthetic example. No team or player footage is attached.",
                    "sequence": list(sequence),
                    "coaching_points": ["Walk through the timing before increasing speed."],
                },
            )
            PlaybookDiagram.objects.create(draft=draft, image=make_diagram(name, positions, moves))
            play = create_play_from_draft(draft)
            self.stdout.write(f"Created: {name} ({play.page_id})")
