# make content my-new-post
# → content/articles/my-new-post/index.md + images/

.DEFAULT_GOAL := help

ifneq ($(filter content,$(MAKECMDGOALS)),)
  EXTRA := $(wordlist 2,$(words $(MAKECMDGOALS)),$(MAKECMDGOALS))
  SLUG := $(firstword $(EXTRA))
  REST := $(wordlist 2,$(words $(EXTRA)),$(EXTRA))
  $(foreach t,$(EXTRA),$(eval $(t):;@:))
endif

.PHONY: help content

help:
	@echo "make content <slug>    Create content/articles/<slug>/index.md"

content:
	@if [ -z "$(SLUG)" ] || [ -n "$(REST)" ]; then \
		echo "Usage: make content <slug>"; \
		echo "Example: make content my-new-post"; \
		exit 1; \
	fi
	@node scripts/new-article.mjs "$(SLUG)"
