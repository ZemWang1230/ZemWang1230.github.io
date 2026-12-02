# make content my-new-post
# → content/articles/my-new-post/index.md + images/

.DEFAULT_GOAL := help

ifneq ($(filter content,$(MAKECMDGOALS)),)
  EXTRA := $(wordlist 2,$(words $(MAKECMDGOALS)),$(MAKECMDGOALS))
  SLUG := $(firstword $(EXTRA))
  REST := $(wordlist 2,$(words $(EXTRA)),$(EXTRA))
  $(foreach t,$(EXTRA),$(eval $(t):;@:))
endif

.PHONY: help up down delete preview check logs content

help:
	@echo "make up                Start the development site"
	@echo "make preview           Build and serve the Pages export"
	@echo "make down              Stop services, keep project volumes"
	@echo "make delete            Stop services and delete project volumes"
	@echo "make check             Validate and build the static export"
	@echo "make content <slug>    Create content/articles/<slug>/index.md"

up:
	BLOG_STAGE=development docker compose up -d --build --wait

preview:
	BLOG_STAGE=preview docker compose up -d --build --wait

down:
	docker compose down --remove-orphans

delete:
	docker compose down -v --remove-orphans

check:
	BLOG_STAGE=preview docker compose build web

logs:
	docker compose logs -f web

content: export ARTICLE_SLUG := $(SLUG)
content:
	@if [ -z "$$ARTICLE_SLUG" ] || [ "$(words $(EXTRA))" != "1" ]; then \
		echo "Usage: make content <slug>"; \
		echo "Example: make content my-new-post"; \
		exit 1; \
	fi
	@docker compose run --rm --build --no-deps web node scripts/new-article.mjs "$$ARTICLE_SLUG"
