"""Player onboarding keeps Django's existing CSRF-protected cookie session."""

import json
import secrets

from django.core.exceptions import ValidationError
from django.db import IntegrityError
from django.http import JsonResponse
from django.shortcuts import render
from django.utils.decorators import method_decorator
from django.views import View
from django.views.decorators.debug import sensitive_post_parameters, sensitive_variables

from plane.authentication.adapter.error import AUTHENTICATION_ERROR_CODES, AuthenticationException
from plane.license.utils.instance_value import get_configuration_value
from plane.utils.diagnostic_logging import emit
from plane.utils.player_invitations import (
    IncorrectInvitationPassword,
    InvalidPlayerInvitation,
    accept_player_ticket,
    player_app_url,
    preview_player_ticket,
)


def private(response, script_nonce=None):
    response["Cache-Control"] = "private, no-store"
    response["Referrer-Policy"] = "no-referrer"
    if response.get("Content-Type", "").startswith("text/html"):
        # Keep a same-site HTTPS origin available to Django's CSRF check
        # without propagating a legacy ticket in the referrer path/query.
        response["Referrer-Policy"] = "strict-origin"
        script_policy = f"script-src 'nonce-{script_nonce}'; connect-src 'self'; " if script_nonce else ""
        response["Content-Security-Policy"] = (
            script_policy + "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; "
            "base-uri 'none'; frame-ancestors 'none'"
        )
    return response


@sensitive_variables()
def render_invitation_form(request, token, *, form_error=None):
    try:
        details = preview_player_ticket(token)
    except InvalidPlayerInvitation:
        details = None

    if details is None:
        error = "Invitation unavailable or expired. Ask your coach for a new invitation."
    elif request.user.is_authenticated and request.user.email.lower() != details["email"].lower():
        error = (
            "You are signed in with a different account. Open this invitation in a private "
            "browser window, or sign out of Plane first, then reopen the invitation "
            "to continue with your invited email."
        )
    else:
        script_nonce = secrets.token_urlsafe(24)
        return private(
            render(
                request,
                "emails/invitations/player_onboarding.html",
                {
                    "script_nonce": script_nonce,
                    "invitation": details,
                    "token": token,
                    "app_url": player_app_url(token),
                    "form_error": form_error,
                },
                status=400 if form_error else 200,
            ),
            script_nonce=script_nonce,
        )

    return private(render(request, "emails/invitations/player_onboarding.html", {"error": error}, status=400))


@method_decorator(sensitive_post_parameters(), name="dispatch")
class PlayerInvitationPreviewEndpoint(View):
    @sensitive_variables()
    def post(self, request):
        try:
            payload = json.loads(request.body)
            if not isinstance(payload, dict) or set(payload) != {"token"}:
                raise InvalidPlayerInvitation()
            return private(JsonResponse(preview_player_ticket(payload["token"])))
        except (InvalidPlayerInvitation, ValueError, TypeError):
            return private(JsonResponse({"detail": "Invitation unavailable or expired."}, status=400))


@method_decorator(sensitive_post_parameters(), name="dispatch")
class PlayerInvitationLandingEndpoint(View):
    @sensitive_variables()
    def get(self, request):
        if not request.GET:
            nonce = secrets.token_urlsafe(24)
            return private(
                render(
                    request,
                    "emails/invitations/player_onboarding.html",
                    {"bootstrap": True, "script_nonce": nonce},
                ),
                script_nonce=nonce,
            )
        tokens = request.GET.getlist("token")
        return render_invitation_form(request, tokens[0] if len(tokens) == 1 else "")

    @sensitive_variables()
    def post(self, request):
        if request.content_type != "application/x-www-form-urlencoded" or len(request.body) > 4096:
            return render_invitation_form(request, "")
        tokens = request.POST.getlist("token")
        return render_invitation_form(request, tokens[0] if len(tokens) == 1 else "")


@method_decorator(sensitive_post_parameters(), name="dispatch")
class PlayerInvitationAcceptEndpoint(View):
    @sensitive_variables()
    def post(self, request):
        values = request.POST
        token = values.get("token", "")
        browser = values.get("browser")
        generic_error = "Invitation acceptance failed. Check the invitation and your password."
        password_error = (
            "The password did not match this account. Try your Player password or ask your coach to reset it."
        )

        def reject(code, message):
            emit("player.invitation.rejected", outcome="error", fields={"error_code": code})
            if browser:
                return render_invitation_form(request, token, form_error=message)
            return private(JsonResponse({"detail": message}, status=400))

        try:
            if set(values) - {"token", "name", "password", "csrfmiddlewaretoken", "browser", "password_confirm"}:
                raise InvalidPlayerInvitation()
            name, password = values.get("name", ""), values.get("password", "")
            if not password or len(password) > 128 or len(name) > 150:
                raise InvalidPlayerInvitation()
            (enabled,) = get_configuration_value([{"key": "ENABLE_EMAIL_PASSWORD", "default": "1"}])
            if enabled == "0":
                return reject("PASSWORD_LOGIN_DISABLED", "Password sign-in is disabled. Ask your coach for help.")
            details = preview_player_ticket(token) if browser else {}
            if browser and not details["account_exists"] and password != values.get("password_confirm"):
                return reject("PASSWORD_CONFIRMATION_MISMATCH", "The passwords did not match. Enter them again.")
            user = accept_player_ticket(request, token, name, password)
            if browser:
                return private(
                    render(
                        request,
                        "emails/invitations/player_onboarding.html",
                        {
                            "completed": True,
                            "pending_program": details["program_name"] if details.get("link_existing_player") else "",
                        },
                    )
                )
            return private(JsonResponse({"accepted": True, "user_id": str(user.id)}))
        except IncorrectInvitationPassword:
            return reject("INCORRECT_PASSWORD", password_error)
        except AuthenticationException as exc:
            if exc.error_code == AUTHENTICATION_ERROR_CODES["AUTHENTICATION_FAILED_SIGN_IN"]:
                return reject("INCORRECT_PASSWORD", password_error)
            if exc.error_code == AUTHENTICATION_ERROR_CODES["INVALID_PASSWORD"]:
                return reject("INVALID_PASSWORD", "Choose a stronger password and try again.")
            return reject("INVITATION_AUTHENTICATION_FAILED", generic_error)
        except (InvalidPlayerInvitation, ValidationError):
            return reject("INVALID_INVITATION", generic_error)
        except IntegrityError:
            return reject(
                "INVITATION_LINK_CONFLICT", "We could not link your account. Try again or ask your coach for help."
            )
