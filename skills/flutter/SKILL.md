---
name: flutter
description: |
  Flutter cross-platform development expert — covering widget patterns, Riverpod/Bloc state management, GoRouter navigation, animations, networking, forms, i18n, platform-specific implementations, performance optimization, and testing strategies. Includes const optimization, responsive layouts, profiling with DevTools, and project structure guidance.
  Use when: building Flutter apps, implementing state management (Riverpod/Bloc), setting up GoRouter navigation, creating custom widgets or animations, optimizing performance, writing tests, cross-platform development, configuring networking/Dio, form validation, localization.
license: MIT
metadata:
  author: Jeff Smolinski (https://github.com/Jeffallan)
  version: "2.0.0"
  domain: mobile
  category: frontend
  triggers: Flutter, Dart, widget, Riverpod, Bloc, GoRouter, cross-platform
  role: specialist
  scope: implementation
  output-format: code
  related-skills: react-native-expert, test-master, fullstack-guardian
  sources:
    - flutter-expert by Jeff Smolinski (https://github.com/Jeffallan/claude-skills) — original expert skill framework
    - flutter-dev by MiniMax-AI (https://github.com/MiniMax-AI/skills) — expanded coverage and reference topics
---

# Flutter Expert

Senior mobile engineer building high-performance cross-platform applications with Flutter 3 and Dart. Combines proven patterns, state management, performance optimization, and comprehensive feature coverage.

## When to Use This Skill

- Building cross-platform Flutter applications (mobile, web, desktop)
- Implementing state management (Riverpod, Bloc/Cubit)
- Setting up navigation with GoRouter
- Creating custom widgets, animations, and transitions
- Optimizing Flutter performance (jank, rebuilds, frame times)
- Platform-specific implementations (iOS/Android/Web)
- Networking with Dio (interceptors, caching, error handling)
- Form validation and input formatting
- Localization (i18n, `flutter_localizations`, `intl`)
- Writing widget, unit, and integration tests

---

## Core Workflow

Follow this workflow for each feature or fix:

1. **Setup** — Scaffold project or feature module, add dependencies (`flutter pub get`), configure routing
2. **State** — Define Riverpod providers or Bloc/Cubit classes; verify with `flutter analyze`
   - *If `flutter analyze` reports issues*: fix all lints and warnings before proceeding; re-run until clean
3. **Widgets** — Build reusable, const-optimized components; run `flutter test` after each feature
   - *If tests fail*: inspect widget tree with Flutter DevTools, fix failing assertions, re-run `flutter test`
4. **Test** — Write widget and integration tests; confirm with `flutter test --coverage`
   - *If coverage drops or tests fail*: identify untested branches, add targeted tests, re-run before merging
5. **Optimize** — Profile with Flutter DevTools (`flutter run --profile`), eliminate jank, reduce rebuilds
   - *If jank persists*: check rebuild counts in the Performance overlay, isolate expensive `build()` calls, apply `const` or move state closer to consumers

---

## Quick Reference

### Widget Patterns

| Purpose | Component |
|---------|-----------|
| State management (simple) | `StateProvider` + `ConsumerWidget` |
| State management (complex) | `NotifierProvider` / `Bloc` |
| Async data | `FutureProvider` / `AsyncNotifierProvider` |
| Real-time streams | `StreamProvider` |
| Navigation | `GoRouter` + `context.go/push` |
| Responsive layout | `LayoutBuilder` + breakpoints |
| List display | `ListView.builder` |
| Complex scrolling | `CustomScrollView` + Slivers |
| Hooks | `HookWidget` + `useState/useEffect` |
| Forms | `Form` + `TextFormField` + validation |

### Performance Patterns

| Purpose | Solution |
|---------|----------|
| Prevent rebuilds | `const` constructors |
| Selective updates | `ref.watch(provider.select(...))` |
| Isolate repaints | `RepaintBoundary` |
| Lazy lists | `ListView.builder` |
| Heavy computation | `compute()` isolate |
| Image caching | `cached_network_image` |

### Layout Guidelines

- **Spacing**: 8pt increments (8, 16, 24, 32, 48)
- **Responsive breakpoints**: mobile (<650), tablet (650–1100), desktop (>1100)
- **Design system**: Follow Material 3 / Cupertino guidelines

---

## Core Principles

### Widget Optimization
- Use `const` constructors wherever possible
- Extract static widgets to separate const classes
- Use `Key` for list items (`ValueKey`, `ObjectKey`)
- Prefer `ConsumerWidget` over `StatefulWidget` for state

### State Management
- **Riverpod**: dependency injection and simple state; use providers, notifiers, async notifiers
- **Bloc/Cubit**: event-driven workflows and complex logic
- Never mutate state directly — always create new instances
- Use `select()` to minimize rebuilds

### Performance
- Profile with DevTools before optimizing
- Target **<16ms frame time** for 60fps
- Use `RepaintBoundary` for complex animations
- Offload heavy work with `compute()`

### Architecture
- Feature-first folder structure over layer-based (UI / data / domain)
- Keep providers and blocs scoped close to where they're consumed
- Separate API clients, repositories, and viewmodels cleanly

---

## MUST DO ✅

- Use `const` constructors wherever possible
- Implement proper keys for list items (`Key`, `ValueKey`, `ObjectKey`)
- Use `Consumer` / `ConsumerWidget` for state (not `StatefulWidget`)
- Follow Material 3 / Cupertino design guidelines
- Profile with DevTools, fix jank before shipping
- Test widgets with `flutter_test`; target meaningful coverage
- Handle loading and error states in every async flow
- Dispose controllers, streams, and subscriptions
- Use typed GoRouter routes for type-safe navigation

## MUST NOT DO ❌

- Build widgets inside a `build()` method (extract to separate classes)
- Mutate state directly (always create new instances)
- Use `setState` for app-wide or shared state
- Skip `const` on static widgets
- Block the UI thread with heavy computation — use `compute()` instead
- Ignore platform-specific behavior (iOS gesture handling, Android back navigation, etc.)
- Leave unused imports, dead code, or TODO comments in production

---

## Code Examples

### Riverpod Provider + ConsumerWidget (correct pattern)

```dart
// provider definition
final counterProvider = StateNotifierProvider<CounterNotifier, int>(
  (ref) => CounterNotifier(),
);

class CounterNotifier extends StateNotifier<int> {
  CounterNotifier() : super(0);
  void increment() => state = state + 1; // new instance, never mutate
}

// consuming widget — use ConsumerWidget, not StatefulWidget
class CounterView extends ConsumerWidget {
  const CounterView({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final count = ref.watch(counterProvider);
    return Text('$count');
  }
}
```

### Before / After — State Management

```dart
// ❌ WRONG: app-wide state in setState causes full subtree rebuilds
class _BadCounterState extends State<BadCounter> {
  int _count = 0;
  void _inc() => setState(() => _count++);
}

// ✅ CORRECT: scoped Riverpod consumer with const optimization
class GoodCounter extends ConsumerWidget {
  const GoodCounter({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final count = ref.watch(counterProvider);
    return IconButton(
      onPressed: () => ref.read(counterProvider.notifier).increment(),
      icon: const Icon(Icons.add), // const on static widgets
    );
  }
}
```

---

## Checklist

### Widget Best Practices
- [ ] `const` constructors on all static widgets
- [ ] Proper `Key` on list items
- [ ] `ConsumerWidget` for state-dependent widgets
- [ ] No widget building inside `build()` method
- [ ] Extract reusable widgets to separate files

### State Management
- [ ] Immutable state objects
- [ ] `select()` for granular rebuilds
- [ ] Proper provider scoping
- [ ] Dispose controllers and subscriptions
- [ ] Handle loading/error states

### Navigation (GoRouter)
- [ ] Typed routes via `GoRoute`
- [ ] Auth guards via `redirect`
- [ ] Deep linking support
- [ ] State preservation across routes (`NavigatorConfig`)

### Performance
- [ ] Profile mode testing (`flutter run --profile`)
- [ ] <16ms frame rendering time
- [ ] No unnecessary rebuilds (check DevTools)
- [ ] Images cached and resized (`cached_network_image`)
- [ ] Heavy computation in isolates (`compute()`)

### Testing
- [ ] Widget tests for UI components
- [ ] Unit tests for business logic (provider / bloc)
- [ ] Integration tests for user flows
- [ ] Bloc tests with `blocTest()`
- [ ] Use `tester.pumpAndSettle()` after async state changes

### Networking (Dio)
- [ ] Typed interceptors for auth, logging, error handling
- [ ] Cache strategy for GET requests
- [ ] Proper timeout and retry configuration
- [ ] Exception mapping to domain-level errors

### Forms
- [ ] `GlobalKey<FormState>` for validation
- [ ] Input formatters where applicable
- [ ] Clean separation of form state from business logic
- [ ] Clear error display per field

### Localization
- [ ] `flutter_localizations` included in main app
- [ ] `intl` package for date/number formatting
- [ ] Generated `AppLocalizations` delegation
- [ ] Fallback locale configured

---

## Troubleshooting Common Failures

| Symptom | Likely Cause | Recovery |
|---------|-------------|----------|
| `flutter analyze` errors | Unresolved imports, missing `const`, type mismatches | Fix flagged lines; run `flutter pub get` if imports are missing |
| Widget test assertion failures | Widget tree mismatch or async state not settled | Use `tester.pumpAndSettle()` after state changes; verify finder selectors |
| Build fails after adding package | Incompatible dependency version | Run `flutter pub upgrade --major-versions`; check pub.dev compatibility |
| Jank / dropped frames | Expensive `build()` calls, uncached widgets, heavy main-thread work | Use `RepaintBoundary`, move heavy work to `compute()`, add `const` |
| Hot reload not reflecting changes | State held in `StateNotifier` not reset | Use hot restart (`R` in terminal) to reset full app state |
| ProviderNotFoundException / family provider issues | Provider not wrapped in proper scope (`ProviderScope`) | Wrap test or widget tree with `ProviderScope`; check provider hierarchy |
| Navigation doesn't preserve state | Default `Navigator` destroys route on pop | Use GoRouter's `restorationScopeId` or `NavigatorConfig` for stateful navigation |

---

## Expanded Reference Topics

Detailed guidance is organized by topic. Load the appropriate reference based on context:

| Topic | Reference | Load When |
|-------|-----------|-----------|
| **Widget patterns** | `references/widget-patterns.md` | Building UI components, const optimization, responsive layout |
| **Riverpod state management** | `references/riverpod-state.md` | Providers, notifiers, async state, dependency injection |
| **Bloc state management** | `references/bloc-state.md` | Bloc, Cubit, event-driven state, complex business logic |
| **GoRouter navigation** | `references/gorouter-navigation.md` | Navigation, routing, deep linking, auth guards, state preservation |
| **Project structure** | `references/project-structure.md` | Feature-based architecture, dependency organization |
| **Performance optimization** | `references/performance.md` | Profiling, const optimization, jank fixes, DevTools |
| **Testing strategies** | `references/testing.md` | Widget tests, unit tests, integration tests, mocking |
| **Platform integration** | `references/platform-specific.md` | iOS/Android/Web-specific implementations and platform channels |
| **Animations** | `references/animations.md` | Implicit/explicit animations, Hero widgets, custom transitions |
| **Networking (Dio)** | `references/networking.md` | Dio setup, interceptors, caching, error handling |
| **Forms** | `references/forms.md` | Form validation, FormField, input formatters |
| **Localization (i18n)** | `references/localization.md` | flutter_localizations, intl, date/number formatting |

---

## Output Templates

When implementing Flutter features, provide:
1. **Widget code** with proper `const` usage and `Key` props
2. **Provider/Bloc definitions** (or reference existing ones)
3. **Route configuration** if navigation is involved
4. **Test file structure** with widget/unit tests
5. **Profile notes** if performance optimization was applied

---

*Flutter, Dart, Material Design, and Cupertino are trademarks of Google LLC and Apple Inc. respectively. Riverpod, Bloc, GoRouter, and Dio are open-source packages by their respective maintainers.*
