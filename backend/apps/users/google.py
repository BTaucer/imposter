"""Google's OAuth endpoints. The only module that talks to Google."""

import logging
from dataclasses import dataclass
from urllib.parse import urlencode

import requests
from django.conf import settings
from google.auth.exceptions import GoogleAuthError
from google.auth.transport.requests import Request as GoogleRequest
from google.oauth2 import id_token

from apps.core.exceptions import ApplicationError

logger = logging.getLogger(__name__)

AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
TIMEOUT_SECONDS = 10


@dataclass(frozen=True)
class GoogleIdentity:
    google_id: str
    email: str
    name: str
    avatar_url: str


def google_is_configured() -> bool:
    return bool(settings.GOOGLE_CLIENT_ID and settings.GOOGLE_CLIENT_SECRET)


def _redirect_uri() -> str:
    return f"{settings.APP_URL}/api/auth/google/callback"


def google_authorize_url(*, state: str) -> str:
    query = urlencode(
        {
            "client_id": settings.GOOGLE_CLIENT_ID,
            "redirect_uri": _redirect_uri(),
            "response_type": "code",
            "scope": "openid email profile",
            "prompt": "select_account",
            "state": state,
        }
    )
    return f"{AUTHORIZE_URL}?{query}"


def google_identity_fetch(*, code: str) -> GoogleIdentity:
    """Exchange the one-time code for the identity of the person who approved it."""
    try:
        response = requests.post(
            TOKEN_URL,
            data={
                "code": code,
                "client_id": settings.GOOGLE_CLIENT_ID,
                "client_secret": settings.GOOGLE_CLIENT_SECRET,
                "redirect_uri": _redirect_uri(),
                "grant_type": "authorization_code",
            },
            timeout=TIMEOUT_SECONDS,
        )
        if not response.ok:
            # The body holds Google's error code, never a token.
            logger.warning("Google refused the code: %s %s", response.status_code, response.text[:300])
            raise ApplicationError("Google prijava nije uspjela.")
        claims = id_token.verify_oauth2_token(
            response.json()["id_token"],
            GoogleRequest(),
            settings.GOOGLE_CLIENT_ID,
            clock_skew_in_seconds=10,
        )
    except (requests.RequestException, GoogleAuthError, ValueError, KeyError) as exc:
        logger.warning("Google sign-in failed", exc_info=exc)
        raise ApplicationError("Google prijava nije uspjela.") from exc

    return GoogleIdentity(
        google_id=claims["sub"],
        email=claims.get("email", ""),
        name=claims.get("name", ""),
        avatar_url=claims.get("picture", ""),
    )
