FROM maven:3.9-eclipse-temurin-17 AS poi-build
WORKDIR /build
COPY java/pom.xml ./pom.xml
COPY java/src ./src
RUN mvn --batch-mode --no-transfer-progress package -DskipTests

FROM node:24-bookworm-slim
ENV NODE_ENV=production TZ=America/Sao_Paulo FILES_POI_JAR=/opt/portal-files/poi-helper.jar
RUN apt-get update && apt-get install -y --no-install-recommends openjdk-17-jre-headless cron gosu tzdata ca-certificates util-linux && rm -rf /var/lib/apt/lists/*
WORKDIR /usr/src/app
COPY app/package.json app/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY app/ ./
# Mounted source trees may carry owner-only permissions. Runtime drops to node.
RUN chmod 0755 /usr/src/app && chmod 0644 package.json package-lock.json \
    && find src scripts -type d -exec chmod 0755 {} + \
    && find src scripts -type f -exec chmod 0644 {} + \
    && gosu node node -e "require('./src/server')"
COPY --from=poi-build /build/target/portal-files-poi-1.0.0.jar /opt/portal-files/poi-helper.jar
COPY docker/entrypoint.sh /usr/local/bin/portal-files-entrypoint
COPY docker/portal-files.cron /etc/cron.d/portal-files
RUN chmod 0755 /usr/local/bin/portal-files-entrypoint && chmod 0644 /etc/cron.d/portal-files && mkdir -p /var/lib/portal-files && chown node:node /var/lib/portal-files
EXPOSE 3010
ENTRYPOINT ["portal-files-entrypoint"]
CMD ["node", "src/server.js"]
