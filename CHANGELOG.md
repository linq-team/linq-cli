# Changelog

Release notes after 2.8.0 are published on [GitHub Releases](https://github.com/linq-team/linq-cli/releases). This file is no longer updated.

# [2.8.0](https://github.com/linq-team/linq-cli/compare/v2.7.0...v2.8.0) (2026-11-18)


### Features

* **upgrade:** point to dashboard checkout + notify on stale CLI version ([#46](https://github.com/linq-team/linq-cli/issues/46)) ([0ad0a5d](https://github.com/linq-team/linq-cli/commit/0ad0a5d6d71d038fcaaa8969f8f7a4ecd047716d))

# [2.7.0](https://github.com/linq-team/linq-cli/compare/v2.6.0...v2.7.0) (2026-10-06)


### Features

* **webhooks:** verify relay event signatures in `webhooks listen` ([#44](https://github.com/linq-team/linq-cli/issues/44)) ([118a568](https://github.com/linq-team/linq-cli/commit/118a5683b801cf43f56cb11722e021a719b0ea6e))

# [2.6.0](https://github.com/linq-team/linq-cli/compare/v2.5.2...v2.6.0) (2026-08-25)


### Features

* **signup:** add --ref to attribute signups to the originating site visit ([833dc25](https://github.com/linq-team/linq-cli/commit/833dc253fa6de002d13328ef3f3c9fd007a7d502)), closes [skywalker-next#844](https://github.com/skywalker-next/issues/844)

## [2.5.2](https://github.com/linq-team/linq-cli/compare/v2.5.1...v2.5.2) (2026-07-27)


### Bug Fixes

* **login:** do not prompt for a default number without a TTY ([#42](https://github.com/linq-team/linq-cli/issues/42)) ([7903eb9](https://github.com/linq-team/linq-cli/commit/7903eb94ef265df141b3e0b3c03f7bf981808d93))

## [2.5.1](https://github.com/linq-team/linq-cli/compare/v2.5.0...v2.5.1) (2026-07-27)


### Bug Fixes

* **webhooks:** forward Standard Webhooks headers from listen --forward-to ([#41](https://github.com/linq-team/linq-cli/issues/41)) ([c827740](https://github.com/linq-team/linq-cli/commit/c8277406293846b8bd2b0282526ea0e102bd1e30))

# [2.5.0](https://github.com/linq-team/linq-cli/compare/v2.4.0...v2.5.0) (2026-05-27)


### Features

* print shareable link after contacts add ([#38](https://github.com/linq-team/linq-cli/issues/38)) ([5b9de22](https://github.com/linq-team/linq-cli/commit/5b9de22d316042d71e9297cb9dc5b98e24ca8264))

# [2.4.0](https://github.com/linq-team/linq-cli/compare/v2.3.0...v2.4.0) (2026-05-26)


### Features

* linq number rename, tier+line model, upgrade command ([#37](https://github.com/linq-team/linq-cli/issues/37)) ([b9e0233](https://github.com/linq-team/linq-cli/commit/b9e0233ca33a79e63b26f193046f0427bab2825a))

# [2.3.0](https://github.com/linq-team/linq-cli/compare/v2.2.0...v2.3.0) (2026-05-22)


### Features

* ai-agent quickstart and json-first output ([#36](https://github.com/linq-team/linq-cli/issues/36)) ([58edcc8](https://github.com/linq-team/linq-cli/commit/58edcc8a4e13dfa05bf100088d463fd81d2ec209))

# [2.2.0](https://github.com/linq-team/linq-cli/compare/v2.1.0...v2.2.0) (2026-05-21)


### Features

* add animated CLI banner with static logo fallback ([#33](https://github.com/linq-team/linq-cli/issues/33)) ([7c3984e](https://github.com/linq-team/linq-cli/commit/7c3984e14311670f37046f6180e238808979d899))

# [2.1.0](https://github.com/linq-team/linq-cli/compare/v2.0.2...v2.1.0) (2026-05-21)


### Features

* token management commands + login UX cleanup ([#32](https://github.com/linq-team/linq-cli/issues/32)) ([4760f65](https://github.com/linq-team/linq-cli/commit/4760f6503c1dad21822eb8dd7d548847aaf7f0ac))

## [2.0.2](https://github.com/linq-team/linq-cli/compare/v2.0.1...v2.0.2) (2026-05-20)


### Bug Fixes

* restore message + phone IDs in list output, clarify direction ([#31](https://github.com/linq-team/linq-cli/issues/31)) ([9566e64](https://github.com/linq-team/linq-cli/commit/9566e64ae94ab6217237a9b6b19a047eb7c4b001))

## [2.0.1](https://github.com/linq-team/linq-cli/compare/v2.0.0...v2.0.1) (2026-05-19)


### Bug Fixes

* lower shared line contact limit copy to 20 ([b7fe66e](https://github.com/linq-team/linq-cli/commit/b7fe66e33e0a7ae1024b673827cf806cd381715a))

# [2.0.0](https://github.com/linq-team/linq-cli/compare/v1.3.0...v2.0.0) (2026-05-14)


* feat!: redesigned CLI experience ([b128ecc](https://github.com/linq-team/linq-cli/commit/b128ecc1d1943f6ba7086cd82db91209f4d42f89))


### BREAKING CHANGES

* linq signup and linq login now use email verification. Old CLI installs cannot sign up new users.

# [1.3.0](https://github.com/linq-team/linq-cli/compare/v1.2.0...v1.3.0) (2026-04-07)


### Features

* show message IDs in messages list output ([66cb534](https://github.com/linq-team/linq-cli/commit/66cb5347b32cf7f391f956a15e7e8290afcf4b37))

# [1.2.0](https://github.com/linq-team/linq-cli/compare/v1.1.4...v1.2.0) (2026-04-04)


### Features

* upgrade @linqapp/sdk to 0.15.1 ([095900b](https://github.com/linq-team/linq-cli/commit/095900b8fba35948083da4d0ccaa04b9ab956c91))

## [1.1.4](https://github.com/linq-team/linq-cli/compare/v1.1.3...v1.1.4) (2026-04-03)


### Bug Fixes

* show full IDs and descriptive missing-flag errors ([#25](https://github.com/linq-team/linq-cli/issues/25)) ([1d105c0](https://github.com/linq-team/linq-cli/commit/1d105c0dfdf78db0d2aa1591e5d687bac418cb31))

## [1.1.3](https://github.com/linq-team/linq-cli/compare/v1.1.2...v1.1.3) (2026-02-24)


### Bug Fixes

* add Sentry instrumentation for signup funnel ([0012554](https://github.com/linq-team/linq-cli/commit/00125542a4ab7d0e1a45f4447b78ffe770fd837e))

## [1.1.2](https://github.com/linq-team/linq-cli/compare/v1.1.1...v1.1.2) (2026-02-16)


### Bug Fixes

* use human-readable names for release artifacts ([#7](https://github.com/linq-team/linq-cli/issues/7)) ([33c2694](https://github.com/linq-team/linq-cli/commit/33c2694d95d168edb163e191f7fb39edf0f4b902))

## [1.1.1](https://github.com/linq-team/linq-cli/compare/v1.1.0...v1.1.1) (2026-02-16)


### Bug Fixes

* cache GitHub token and handle non-TTY in signup ([bfdd3b6](https://github.com/linq-team/linq-cli/commit/bfdd3b622cfa7c2bc5e86359d144e08226cb9cb9))

# [1.1.0](https://github.com/linq-team/linq-cli/compare/v1.0.2...v1.1.0) (2026-02-16)


### Features

* multi-profile config with dedicated sandbox profile ([0f4a204](https://github.com/linq-team/linq-cli/commit/0f4a204ae0070a11ffb86db18fe82a0f6985c4a5))

## [1.0.2](https://github.com/linq-team/linq-cli/compare/v1.0.1...v1.0.2) (2026-02-16)


### Bug Fixes

* replace manual prompt with ephemeral webhook in signup flow ([f68561a](https://github.com/linq-team/linq-cli/commit/f68561a804327b71ffd544a216067c64c0a6571b))

## [1.0.1](https://github.com/linq-team/linq-cli/compare/v1.0.0...v1.0.1) (2026-02-15)


### Bug Fixes

* enrich telemetry with non-PII partner context ([#6](https://github.com/linq-team/linq-cli/issues/6)) ([807b4fb](https://github.com/linq-team/linq-cli/commit/807b4fb78f1fbeb1209352ad0021c50e62a03946))

# Changelog

All notable changes to this project will be documented in this file.
