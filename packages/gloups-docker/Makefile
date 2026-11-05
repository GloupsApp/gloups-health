# Local development services. Run from the repository root:
#   make -C packages/gloups-docker <target>

COMPOSE = docker compose -f docker-compose.dev.yml

.PHONY: dev-up dev-down dev-reset

dev-up:
	$(COMPOSE) up -d --wait

dev-down:
	$(COMPOSE) down

dev-reset:
	$(COMPOSE) down -v
