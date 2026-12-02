# make content my-new-post
# → content/articles/my-new-post/index.md + images/

.DEFAULT_GOAL := help

ifeq ($(firstword $(MAKECMDGOALS)),content)
ifneq ($(words $(MAKECMDGOALS)),2)
$(error Usage: make content <slug>)
endif

.PHONY: content
content: export ARTICLE_SLUG := $(word 2,$(MAKECMDGOALS))
content:
	@docker compose run --rm --build --no-deps web node scripts/new-article.mjs "$$ARTICLE_SLUG"

# In this invocation the second word is data, even when it is "down" or "delete".
%: ; @:

else
ifneq ($(filter content,$(MAKECMDGOALS)),)
$(error Run make content <slug> as a separate command)
endif

.PHONY: help up down delete preview check logs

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

endif
