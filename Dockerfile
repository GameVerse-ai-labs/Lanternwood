FROM node:24-slim AS web
WORKDIR /src
COPY package.json ./
COPY client/package.json client/package-lock.json client/
RUN npm --prefix client ci
COPY shared shared
COPY client client
COPY tools/build-web.mjs tools/
ARG GIT_SHA=unversioned
ARG GIT_DIRTY=0
RUN GIT_SHA=$GIT_SHA GIT_DIRTY=$GIT_DIRTY node tools/build-web.mjs

FROM python:3.12-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
COPY backend/requirements.txt backend/
RUN pip install --no-cache-dir -r backend/requirements.txt && useradd -r app
COPY backend backend
COPY shared shared
COPY --from=web /src/client/dist client/dist
USER app
EXPOSE 8000
# One worker only: groves live in this process's memory.
CMD ["sh", "-c", "exec uvicorn backend.app.main:app --host 0.0.0.0 --port ${PORT:-8000} --ws-max-size 4096"]
