FROM ghcr.io/astral-sh/uv:python3.13-bookworm-slim

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1
ENV PATH="/app/.venv/bin:$PATH"

COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev

COPY . .
# Settings need these to import; set on this command only, they are not kept in the image.
RUN SECRET_KEY=build DATABASE_URL=postgresql://build python manage.py collectstatic --noinput

RUN useradd --create-home --uid 1000 appuser
USER appuser

EXPOSE 8000

# ASGI for the rooms' WebSockets: gunicorn runs and restarts the uvicorn workers.
# Keep-alive outlasts the frontend's idle connections: closing first fails requests with ECONNRESET.
# A restart gives open sockets 20 s to close; the phones reconnect by themselves.
CMD ["sh", "-c", "python manage.py migrate --noinput && python manage.py clearsessions && exec gunicorn config.asgi:application --bind 0.0.0.0:8000 --worker-class uvicorn_worker.UvicornWorker --workers ${GUNICORN_WORKERS:-2} --keep-alive 75 --graceful-timeout 20 --access-logfile -"]
