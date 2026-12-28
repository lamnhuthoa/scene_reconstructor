# Design

The app is a small photo studio for 3D. A scene stands on a turntable in the middle, and everything else is arranged around it.

## The logo

Two photos lie over each other at an angle and fold into one solid shape: from flat pictures to a thing with depth. Coral is the photo in front, jade the one behind.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/logo-dark.svg">
  <img src="images/logo.svg" alt="Scene Reconstructor" height="48">
</picture>

## Shape

Each photo in the logo has two round corners, opposite each other. This "photo corner" is the only shape in the app. Buttons, options, pictures and fields all have it, in three sizes.

- **No lines around things that can be pressed.** A surface and its words say what a button is. Lines only divide panels and rows.
- **The main action is part of the layout.** `DockedAction` reaches the edges of its place, and only a corner that touches nothing is round. A screen has one.
- **Options are words.** The chosen one is inked in.

## Colour

| Token | Used for |
| --- | --- |
| `key` (jade) | The brand, the main action, links that stand alone, and what is done |
| `now` (coral) | Only for what is happening now, and the needle of the turntable |
| `dark` | The chosen option, and a strong second action |
| `tint`, `well`, `panel`, `desk` | Surfaces, from the strongest to the quietest |
| `bad` | Failed, or something that deletes |

The colours come from the lotus pond and the roof of the demo scene. Greys carry a little green, so that the colours of a scene are not judged against pure grey. All tokens are in `frontend/src/index.css`, once for the light and once for the dark theme. Text has a contrast of at least 4.5 to 1.

## Type

Archivo, in one file with a variable width. Headings are wide, tool labels on phones are narrow. There are six sizes, and no text in capitals.

## Layout

- From 1024 pixels, a page fits the window: a rail, a top bar, work areas with common edges, and a status bar. Only lists scroll, and a row is never cut.
- Under 1024 pixels the page scrolls. Navigation moves to the bottom, with Create in the middle on phones. The main action stays above it.
- Columns are even, gutters are equal, and rows fill the width. A free place in a grid becomes one wide tile.

## The turntable

The ring has a mark every five degrees and shows from which side one looks. It is part of the scene, so the object hides the marks behind it. During a build it has one mark for each photo, and they glow while the computer works.

## States

Every page has a design for each of these: loading, empty, not connected, private, starting, unable to build, failed, and lost connection. A message says what happened and what to do next.

## Words

Short sentences and plain words. The same thing has the same name everywhere: *build*, *scene*, *engine*, *computer*. A button says what it does.
