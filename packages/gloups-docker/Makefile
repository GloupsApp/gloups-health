# Local services and the API image. Run from the repository root:
#   make -C packages/gloups-docker <target>

COMPOSE = docker compose -f docker-compose.dev.yml
TELEMETRY = $(COMPOSE) --profile telemetry
API = docker compose -f docker-compose.yml --env-file .env

REVISION ?= $(shell git rev-parse --short HEAD)
PLATFORM ?= linux/arm64
TAG ?= local

.PHONY: dev-up dev-down dev-reset telemetry-up telemetry-down telemetry-reset api-build api-up api-down

dev-up:
	$(COMPOSE) up -d --wait

dev-down:
	$(TELEMETRY) down

dev-reset:
	$(TELEMETRY) down -v

telemetry-up:
	$(TELEMETRY) up -d

telemetry-down:
	$(TELEMETRY) stop lgtm clickhouse otel-collector alloy

telemetry-reset:
	$(TELEMETRY) rm -sfv lgtm clickhouse otel-collector alloy
	docker volume rm -f gloups-dev_dev-lgtm-data gloups-dev_dev-clickhouse-data

api-build:
	docker build --platform $(PLATFORM) --build-arg REVISION=$(REVISION) \
		-f gloups-api/Dockerfile -t gloups-api:$(TAG) ../..

api-up:
	$(API) up -d --wait

api-down:
	$(API) down
