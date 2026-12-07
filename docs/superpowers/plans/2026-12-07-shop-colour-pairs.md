# Shop colour-pair refinement Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Apply approved compact coloured cards, transparent Header mark and matching Open buttons.

**Architecture:** Assign colour pairs before ranking; use per-card CSS variables and existing icon-only BrandLockup. Keep detail-page pricing and catalogue order untouched.

**Tech Stack:** Next.js, React, styled-jsx, Node, Playwright.

**Spec:** docs/superpowers/specs/2026-12-07-shop-colour-pairs-design.md

## Global Constraints
No backend, payment, authentication, generated catalogue or global search changes. Existing release gates required.

## Task
- [x] Read Header and Shop exact base, reproduce missing-mark regression and focused absent accent/transparent-logo checks.
- [x] Update source and browser assertions for the five exact pairs, 13/6px corners, transparent logo, one Open link, retained filtering, actual scroll progress and truthful unavailable state.
- [x] Implement scoped Shop card change; preserve SKU search metadata, category keywords and detail destinations.
- [x] Verify focused source predicates and foreground contrast.
- [ ] Run full release regression and immutable browser acceptance on exact committed head; confirm successful deployment SHA.
