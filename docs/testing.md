# Validation

Run `pnpm check` to check the current commit for whitespace errors.
The pre-push hook selects the same check from the CI suite configuration.

The initial repository has no runtime or component tests. Add the owning
suite and its local command here when the first package behavior lands.
Keep fixtures local and use the shared [test checks](https://github.com/MaudeCode/.github/blob/main/CI.md#test-checks).
