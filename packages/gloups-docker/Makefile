# Local services and the API image. Run from the repository root:
#   make -C packages/gloups-docker <target>
#
# Optional make variables:
# PLATFORM - defaults to 'linux/arm64', the production architecture
# TAG      - defaults to 'local'
# GLOUPS_API_URL, GLOUPS_SOCIAL - fixed in the web image, see the Dockerfile
#
# Example: make PLATFORM=linux/amd64 TAG=my-tag prod-build

COMPOSE = docker compose -f docker-compose.dev.yml
TELEMETRY = $(COMPOSE) --profile telemetry
PROD = docker compose -f docker-compose.yml --env-file .env

REVISION ?= $(shell git rev-parse --short HEAD)
PLATFORM ?= linux/arm64
TAG ?= local
GLOUPS_API_URL ?= https://api.gloups.app
GLOUPS_SOCIAL ?=
# Read by the web recipe from its environment, so their values never reach the shell as code.
export GLOUPS_API_URL GLOUPS_SOCIAL

.PHONY: dev-up dev-down dev-reset telemetry-up telemetry-down telemetry-reset prod-build web-build prod-up prod-down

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

web-build:
	cd ../.. && docker build --target web --platform $(PLATFORM) --build-arg REVISION=$(REVISION) \
		--build-arg GLOUPS_API_URL="$$GLOUPS_API_URL" --build-arg GLOUPS_SOCIAL="$$GLOUPS_SOCIAL" \
		-f packages/gloups-docker/gloups/Dockerfile -t gloups-web:$(TAG) .

prod-up:
	$(PROD) up -d --wait

prod-down:
	$(PROD) down
