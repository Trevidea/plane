from django.urls import path

from plane.app.views.playbook import PlaybookConfigEndpoint, PlaybookDraftEndpoint, PlaybookDraftsEndpoint
from plane.app.views.playbook_assignments import (
    PlaybookAssignmentDraftEndpoint,
    PlaybookPublishEndpoint,
    PlaybookRecipientPreviewEndpoint,
)
from plane.app.views.playbook_copies import (
    CoachPlaybookCopyEndpoint,
    PlayerPlaybookCopyEndpoint,
    PlayerPlaybookFilmPlaybackEndpoint,
)
from plane.app.views.playbook_diagnostics import PlaybookPlayerDiagnosticsEndpoint
from plane.app.views.playbook_film import (
    PlaybookFilmApprovalEndpoint,
    PlaybookFilmStatusEndpoint,
    PlaybookRevokeFilmEndpoint,
)
from plane.app.views.playbook_pages import (
    PlaybookCreatePageEndpoint,
    PlaybookDraftDiagramEndpoint,
    PlaybookPlayDiagramEndpoint,
    PlaybookPlayEndpoint,
    PlaybookPlaysEndpoint,
)
from plane.app.views.playbook_tracking import (
    PlaybookTrackingBoardEndpoint,
    PlaybookTrackingDetailEndpoint,
    PlaybookTrackingListEndpoint,
    PlaybookTrackingStageEndpoint,
)


coach_copy = "workspaces/<str:slug>/projects/<uuid:project_id>/playbook/cards/<uuid:issue_id>/copy/"
player_copy = "player/workspaces/<str:slug>/projects/<uuid:project_id>/activities/<uuid:issue_id>/play-copy/"
film_approval = "workspaces/<str:slug>/projects/<uuid:project_id>/playbook/film-approvals/"
tracking = "workspaces/<str:slug>/projects/<uuid:project_id>/playbook/assignments/"
urlpatterns = [
    path(tracking, PlaybookTrackingListEndpoint.as_view(), name="project-playbook-assignments"),
    path(tracking + "board/", PlaybookTrackingBoardEndpoint.as_view(), name="project-playbook-assignment-board"),
    path(
        tracking + "<uuid:publication_id>/",
        PlaybookTrackingDetailEndpoint.as_view(),
        name="project-playbook-assignment",
    ),
    path(
        tracking + "<uuid:publication_id>/cards/<uuid:card_id>/stage/",
        PlaybookTrackingStageEndpoint.as_view(),
        name="project-playbook-assignment-stage",
    ),
    path(film_approval, PlaybookFilmApprovalEndpoint.as_view(), name="project-playbook-film-approvals"),
    path(film_approval + "status/", PlaybookFilmStatusEndpoint.as_view(), name="project-playbook-film-status"),
    path(
        film_approval + "<uuid:approval_id>/revoke/",
        PlaybookRevokeFilmEndpoint.as_view(),
        name="project-playbook-film-revoke",
    ),
    path(
        "workspaces/<str:slug>/projects/<uuid:project_id>/playbook/config/",
        PlaybookConfigEndpoint.as_view(),
        name="project-playbook-config",
    ),
    path(
        "workspaces/<str:slug>/projects/<uuid:project_id>/playbook/drafts/",
        PlaybookDraftsEndpoint.as_view(),
        name="project-playbook-drafts",
    ),
    path(
        "workspaces/<str:slug>/projects/<uuid:project_id>/playbook/drafts/<uuid:draft_id>/",
        PlaybookDraftEndpoint.as_view(),
        name="project-playbook-draft",
    ),
    path(
        "workspaces/<str:slug>/projects/<uuid:project_id>/playbook/drafts/<uuid:draft_id>/diagram/",
        PlaybookDraftDiagramEndpoint.as_view(),
        name="project-playbook-draft-diagram",
    ),
    path(
        "workspaces/<str:slug>/projects/<uuid:project_id>/playbook/drafts/<uuid:draft_id>/create-page/",
        PlaybookCreatePageEndpoint.as_view(),
        name="project-playbook-create-page",
    ),
    path(
        "workspaces/<str:slug>/projects/<uuid:project_id>/playbook/plays/",
        PlaybookPlaysEndpoint.as_view(),
        name="project-playbook-plays",
    ),
    path(
        "workspaces/<str:slug>/projects/<uuid:project_id>/playbook/plays/<uuid:page_id>/",
        PlaybookPlayEndpoint.as_view(),
        name="project-playbook-play",
    ),
    path(
        "workspaces/<str:slug>/projects/<uuid:project_id>/playbook/plays/<uuid:page_id>/diagram/",
        PlaybookPlayDiagramEndpoint.as_view(),
        name="project-playbook-play-diagram",
    ),
    path(
        "workspaces/<str:slug>/projects/<uuid:project_id>/playbook/plays/<uuid:page_id>/recipient-preview/",
        PlaybookRecipientPreviewEndpoint.as_view(),
        name="project-playbook-recipient-preview",
    ),
    path(
        "workspaces/<str:slug>/projects/<uuid:project_id>/playbook/plays/<uuid:page_id>/assignment-draft/",
        PlaybookAssignmentDraftEndpoint.as_view(),
        name="project-playbook-assignment-draft",
    ),
    path(
        "workspaces/<str:slug>/projects/<uuid:project_id>/playbook/plays/<uuid:page_id>/publish/",
        PlaybookPublishEndpoint.as_view(),
        name="project-playbook-publish",
    ),
    path(coach_copy, CoachPlaybookCopyEndpoint.as_view(), name="project-playbook-copy"),
    path(
        coach_copy + "images/<int:image_index>/",
        CoachPlaybookCopyEndpoint.as_view(),
        name="project-playbook-copy-image",
    ),
    path(player_copy, PlayerPlaybookCopyEndpoint.as_view(), name="player-playbook-copy"),
    path(player_copy + "diagnostics/", PlaybookPlayerDiagnosticsEndpoint.as_view(), name="player-playbook-diagnostics"),
    path(coach_copy + "film/<int:film_index>/", CoachPlaybookCopyEndpoint.as_view(), name="project-playbook-copy-film"),
    path(
        coach_copy + "film/<int:film_index>/hls/<path:resource>",
        CoachPlaybookCopyEndpoint.as_view(),
        name="project-playbook-copy-hls",
    ),
    path(
        player_copy + "film/<int:film_index>/playback/",
        PlayerPlaybookFilmPlaybackEndpoint.as_view(),
        name="player-playbook-film-playback",
    ),
    path(
        player_copy + "film/<int:film_index>/", PlayerPlaybookCopyEndpoint.as_view(), name="player-playbook-copy-film"
    ),
    path(
        player_copy + "images/<int:image_index>/",
        PlayerPlaybookCopyEndpoint.as_view(),
        name="player-playbook-copy-image",
    ),
]
