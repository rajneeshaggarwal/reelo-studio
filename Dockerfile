# syntax=docker/dockerfile:1

# ---------- Stage 1: build the React/Vite frontend ----------
FROM node:22-alpine AS frontend-build
WORKDIR /workspace/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# ---------- Stage 2: build the Spring Boot backend with the SPA bundled ----------
FROM maven:3.9-eclipse-temurin-21 AS backend-build
WORKDIR /workspace/backend
COPY backend/pom.xml ./
RUN mvn -B -ntp -DskipTests dependency:go-offline
COPY backend/src ./src
# Vite's production output becomes classpath:/static/ inside the executable jar.
COPY --from=frontend-build /workspace/frontend/dist ./src/main/resources/static
RUN mvn -B -ntp -DskipTests package

# ---------- Stage 3: minimal runtime with Java, ffmpeg and fonts ----------
FROM eclipse-temurin:21-jre-noble

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        ffmpeg \
        fontconfig \
        fonts-dejavu-core \
        curl \
        ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system --gid 10001 reelo \
    && useradd --system --uid 10001 --gid reelo --create-home --home-dir /home/reelo \
        --shell /usr/sbin/nologin reelo

WORKDIR /app

# Copy the versioned executable jar produced by the Maven build.
COPY --from=backend-build --chown=reelo:reelo /workspace/backend/target/reelo-backend-*.jar /app/app.jar

# Persistent state:
#   /app/data    -> H2 database
#   /app/storage -> media, thumbnails, exports, encrypted provider settings and generated master key
RUN mkdir -p /app/data /app/storage && chown -R reelo:reelo /app/data /app/storage

ENV APP_STORAGE_ROOT=/app/storage \
    SERVER_PORT=8080 \
    REELO_COOKIE_SECURE=false \
    H2_CONSOLE_ENABLED=false

VOLUME ["/app/data", "/app/storage"]
EXPOSE 8080

USER reelo

HEALTHCHECK --interval=30s --timeout=5s --start-period=45s --retries=3 \
    CMD curl -fsS http://127.0.0.1:8080/actuator/health | grep -q '"status":"UP"' || exit 1

ENTRYPOINT ["java", "-Djava.awt.headless=true", "-XX:MaxRAMPercentage=75", "-jar", "/app/app.jar"]
