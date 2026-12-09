# Local development services. Run from the repository root:
#   make -C packages/gloups-docker <target>

COMPOSE = docker compose -f docker-compose.dev.yml
TELEMETRY = $(COMPOSE) --profile telemetry

.PHONY: dev-up dev-down dev-reset telemetry-up telemetry-down telemetry-reset

dev-up:
	$(COMPOSE) up -d --wait

dev-down:
	$(TELEMETRY) down

dev-reset:
	$(TELEMETRY) down -v

telemetry-up:
	$(TELEMETRY) up -d

telemetry-down:
	$(TELEMETRY) stop lgtm clickhouse otel-collector alloy glitchtip glitchtip-db

telemetry-reset:
	$(TELEMETRY) rm -sfv lgtm clickhouse otel-collector alloy glitchtip glitchtip-db
	docker volume rm -f gloups-dev_dev-lgtm-data gloups-dev_dev-clickhouse-data \
		gloups-dev_dev-glitchtip-db-data gloups-dev_dev-glitchtip-uploads
