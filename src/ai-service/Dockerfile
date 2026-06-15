FROM ghcr.io/astral-sh/uv:0.11.17 AS uv

FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    libgomp1 \
    && rm -rf /var/lib/apt/lists/*

COPY --from=uv /uv /uvx /bin/
ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1
WORKDIR /app
COPY shared/ /app/shared
COPY ai-service/ /app/ai-service
RUN cd /app/ai-service && uv sync --no-dev
RUN cd /app/ai-service && uv run python -m app.models.train
EXPOSE 8002
HEALTHCHECK --interval=15s --timeout=5s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:8002/health')"
WORKDIR /app/ai-service
CMD ["uv", "run", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8002"]
