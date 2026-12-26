# AgnesFlora — Design System

## Aesthetic Direction

Premium botanical digital herbarium identity tailored to **St. Agnes College (Autonomous), Mangaluru**:

- **Forest Green**: `#0D3B2E` (deep anchor, navigation badges, headers)
- **Emerald**: `#1B6B4F` (light primary accent), `#3CA37A` (dark primary accent)
- **Sage**: `#7FA18C` / `#C9DACF` (secondary botanical tones, borders, muted labels)
- **Ivory**: `#F8F6F0` / `#EFECE2` (light mode canvas & elevated surfaces)
- **Dark Botanical**: `#071712` / `#0C221B` (dark mode canvas & glass panels)

## Typography

- **Display Serif**: `Cormorant Garamond` (titles, hero headlines, specimen names)
- **UI / Body Sans**: `Plus Jakarta Sans` (navigation, paragraphs, filters, mobile UI)
- **Monospace**: `JetBrains Mono` (accession codes, QR codes, system status flags)

## Surface & Motion Principles

- Glassmorphism (`backdrop-filter: blur(18px)` with low-opacity borders) for navigation, filter bars, and specimen showcase panels.
- Web motion via **Framer Motion** wrapped in `<MotionConfig reducedMotion="user">`.
- Subtle 3D botanical leaf sculpture via **React Three Fiber / Three.js**, dynamically loaded client-side with automatic fallback when `prefers-reduced-motion: reduce` is enabled.
- Mobile animations via **React Native Reanimated** sharing the same token source (`@agnesflora/constants`).
