---
name: spec
description: |
  Guide users through spec-driven development: discuss ideas, refine scope, create structured spec files, and set up staged implementation workflows.
  Use when user wants to plan before coding, create specs, or discuss implementation approaches.
license: MIT
allowed-tools: Bash, Read, Write
---

# Spec-Driven Development Workflow

## Overview

This skill guides you through **spec-driven development** where you:
1. **Discuss** ideas and requirements
2. **Refine** scope and approach
3. **Create** a structured spec file

## The Workflow

### Phase 1: Discussion & Discovery
- Explore the problem space
- Identify requirements and constraints
- Discuss potential approaches
- **No code yet** - just thinking and clarifying

### Phase 2: Scope Definition
- Narrow down what's in scope vs out of scope
- Define success criteria
- Identify dependencies and assumptions
- Confirm the spec is actionable

### Phase 3: Spec Creation
- Create a structured spec file on disk
- Include: overview, requirements, architecture, implementation stages
- Save to: `docs/specs/<feature-name>/SPEC.md`
- This becomes your single source of truth

## Spec File Structure

Create specs at `docs/specs/<feature-name>/SPEC.md` with this structure:

```markdown
# Feature Name

## Overview
[High-level description of what this feature does]

## Problem Statement
[What problem are we solving?]

## Requirements
### Functional Requirements
- [ ] Requirement 1
- [ ] Requirement 2

### Non-Functional Requirements
- Performance: [criteria]
- Security: [criteria]
- Scalability: [criteria]

## Architecture (High-Level Only)
[High-level diagram or description of the architecture — delegate deep technical design
(pattern selection, DB schemas, API specs, security architecture) to the architect skill.]

## Implementation Stages

### Stage 1: [Stage Name]
**Goal:** [What this stage achieves]
**Files to create/modify:** [List]
**Acceptance Criteria:** [How to verify it works]
**Dependencies:** [What must exist before this stage]

### Stage 2: [Stage Name]
[Same structure as Stage 1]

[Continue for all stages...]

## Testing Strategy
[How to test each stage]

## Open Questions
[Any unresolved decisions to note]
```

## Usage

### Start a Spec Session
```
Let's plan a new feature. I want to build [brief description].
```

### Request Spec Creation
```
Let's create a spec for this.
```

## Best Practices

### For Discussion Phase
- Be specific about requirements
- Identify edge cases early
- Consider failure modes
- Think about testing strategy

### For Spec Creation
- Keep specs **actionable** but **not overly detailed**
- Include **acceptance criteria** for each stage
- Note **assumptions** and **open questions**
- Use **clear, unambiguous language**
- Use emojis or formatting to **highlight important points**

## Example Workflow

```bash
# 1. Discussion (no files created yet)
User: "I want to add a new API endpoint for user authentication"
Agent: "Let's discuss the requirements..."

# 2. Create spec
User: "Let's create a spec"
Agent: "I'll create docs/specs/auth-api/SPEC.md with our discussion..."
```

## Tips for Context Management

- **Keep specs concise** - 2-5 pages max for most features
- **Each stage should be completable in one session**
- **Reference the spec** in each implementation session
- **Update the spec** if requirements evolve

## Relationship to Other Skills

- **architect**: Use for deep technical design within a stage (pattern selection, DB schemas,
  API design, security architecture). Spec defines *what* and *when*; architect defines *how*.

## When to Use This Workflow

✅ **Good for:**
- New features with unclear requirements
- Complex refactors
- Multi-stage implementations
- When you want to think before coding

❌ **Not needed for:**
- Quick bug fixes
- Simple one-off scripts
- Exploratory prototyping

## Safety Notes

- Never commit secrets or credentials
- Keep specs in version control (they're documentation!)
- Review specs before implementation starts
- Update specs when requirements change
