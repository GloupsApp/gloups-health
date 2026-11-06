# Local services and the API image. Run from the repository root:
#   make -C packages/gloups-docker <target>
#
# Optional make variables:
# PLATFORM - defaults to 'linux/arm64', the production architecture
# TAG      - defaults to 'local'
#
# Example: make PLATFORM=linux/amd64 TAG=my-tag prod-build

COMPOSE = docker compose -f docker-compose.dev.yml
TELEMETRY = $(COMPOSE) --profile telemetry
PROD = docker compose -f docker-compose.yml --env-file .env

REVISION ?= $(shell git rev-parse --short HEAD)
PLATFORM ?= linux/arm64
TAG ?= local

.PHONY: dev-up dev-down dev-reset telemetry-up telemetry-down telemetry-reset prod-build prod-up prod-down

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

prod-build:
	cd ../.. && docker build --target gloups --platform $(PLATFORM) --build-arg REVISION=$(REVISION) \
		-f packages/gloups-docker/gloups/Dockerfile -t gloups-api:$(TAG) .

prod-up:
	$(PROD) up -d --wait

prod-down:
	$(PROD) down
