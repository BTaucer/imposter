"""One settings module for local and production: only the environment differs.

`APP_URL` is the address people open. Whether it starts with https decides the
secure cookie flags, so there is no separate production file to forget about.
"""

from pathlib import Path
from urllib.parse import urlsplit

import environ

BASE_DIR = Path(__file__).resolve().parent.parent

env = environ.Env()

SECRET_KEY = env("SECRET_KEY")
DEBUG = env.bool("DEBUG", default=False)

APP_URL = env("APP_URL", default="http://localhost:3000").rstrip("/")
_app = urlsplit(APP_URL)
IS_HTTPS = _app.scheme == "https"

# Next.js is the only thing in front of us. It passes the browser's host in
# X-Forwarded-Host; "imposter-backend" and "localhost" are the internal names.
USE_X_FORWARDED_HOST = True
ALLOWED_HOSTS = [
    _app.hostname,
    "imposter-backend",
    "localhost",
    "127.0.0.1",
    *env.list("ALLOWED_HOSTS", default=[]),
]
CSRF_TRUSTED_ORIGINS = [APP_URL]
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")

INSTALLED_APPS = [
    "apps.core.admin_config.ImposterAdminConfig",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "rest_framework",
    "apps.core",
    "apps.users",
    "apps.categories",
    "apps.games",
    "apps.rooms",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

# Only the admin renders templates.
TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

# The admin's files, under /api like everything else Django serves.
STATIC_URL = "/api/static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {"BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage"},
}

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"
# Served by uvicorn: HTTP as before, plus the rooms' WebSockets (apps/rooms/consumers.py).
ASGI_APPLICATION = "config.asgi.application"

# How a change reaches the sockets of every server process. docker-compose.yml runs Redis
# and sets REDIS_URL; without it (tests, a single process) it stays in this process's memory.
REDIS_URL = env("REDIS_URL", default="")
CHANNEL_LAYERS = {
    # redis-py gives up reading after 5 s, just when channels' own 5 s wait for a message ends.
    "default": {
        "BACKEND": "channels_redis.core.RedisChannelLayer",
        "CONFIG": {"hosts": [{"address": REDIS_URL, "socket_timeout": 15}]},
    }
    if REDIS_URL
    else {"BACKEND": "channels.layers.InMemoryChannelLayer"}
}

DATABASES = {
    # postgresql://user:password@host:5432/name
    "default": {**env.db_url("DATABASE_URL"), "CONN_MAX_AGE": 60, "CONN_HEALTH_CHECKS": True}
}
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

AUTH_USER_MODEL = "users.User"

LANGUAGE_CODE = "hr"
USE_I18N = True
USE_TZ = True
# Daily word limits reset at midnight in this zone.
TIME_ZONE = "Europe/Zagreb"

REST_FRAMEWORK = {
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_AUTHENTICATION_CLASSES": ["rest_framework.authentication.SessionAuthentication"],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
    "EXCEPTION_HANDLER": "apps.core.exception_handlers.custom_exception_handler",
    # Only views that name a throttle are limited. The room limits are counted in the
    # "shared" cache; the other two in each process's memory.
    "DEFAULT_THROTTLE_RATES": {
        "word_feedback": "120/hour",
        "game_round": "240/hour",
        "room_join_minute": "10/min",
        "room_join_hour": "60/hour",
        "room_create": "20/hour",
        "room_command": "120/min",
    },
}

CACHES = {
    "default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"},
    # A table in the database, made by a migration of apps.rooms.
    "shared": {
        "BACKEND": "django.core.cache.backends.db.DatabaseCache",
        "LOCATION": "shared_cache",
        "OPTIONS": {"MAX_ENTRIES": 100_000},
    },
}

# Own cookie names: cookies ignore the port, so the default names would clash with
# other Django projects running on localhost.
SESSION_COOKIE_NAME = "imposter_session"
SESSION_COOKIE_AGE = 60 * 60 * 24 * 30
SESSION_SAVE_EVERY_REQUEST = True
SESSION_COOKIE_SAMESITE = "Lax"
SESSION_COOKIE_SECURE = IS_HTTPS
CSRF_COOKIE_NAME = "imposter_csrf"  # read by the frontend, so not HttpOnly
CSRF_COOKIE_SAMESITE = "Lax"
CSRF_COOKIE_SECURE = IS_HTTPS
X_FRAME_OPTIONS = "DENY"
LOGOUT_REDIRECT_URL = f"{APP_URL}/"  # where leaving the admin ends

GOOGLE_CLIENT_ID = env("GOOGLE_CLIENT_ID", default="")
GOOGLE_CLIENT_SECRET = env("GOOGLE_CLIENT_SECRET", default="")

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {"simple": {"format": "{levelname} {asctime} {name} {message}", "style": "{"}},
    "handlers": {"console": {"class": "logging.StreamHandler", "formatter": "simple"}},
    "root": {"handlers": ["console"], "level": "INFO"},
    "loggers": {"django": {"handlers": ["console"], "level": "INFO", "propagate": False}},
}
