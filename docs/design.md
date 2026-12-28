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

## Icons

The icons are cut from paper and folded at 45 degrees, like the logo. They are drawn on a grid of 24.

- **Two planes.** The lit plane has the full text colour, the shaded one 66% of it. The lit plane alone must carry the meaning.
- **Thin signs have one plane.** Check, plus, close, arrows and chevrons are never shaded.
- **Strips are 3 wide on a grid of 1.5**, so straight edges are sharp at 16 and 24 pixels. Fine marks and gaps are 1.5.
- **Folds and slopes are 45 degrees.** No outlines and no round line ends. Ends follow the pixel grid.
- **Photos and sheets have the photo corner**, round at the top right and bottom left.
- **Marks are real holes**, so an icon works on every surface.
- **The needle** of the turntable is one triangle. It stands under the ring and under the solid of the Viewer.
- **Where you are, the second plane is jade** (`key`). Create has one plane and becomes a full sheet with the plus cut out.
- Only things that are round in life are round: sun, moon, clock, lens, backdrop, and the soles of shoes.
- Sizes are 16, 20, 22 or 24 pixels. A new icon is checked at 16 first, light and dark.

## Colour

| Token | Used for |
| --- | --- |
| `key` (jade) | The brand, the main action, links that stand alone, and what is done |
| `now` (coral) | Only for what is happening now, and the needle of the turntable |
| `dark` | The chosen option, and a strong second action |
| `tint`, `well`, `panel`, `desk` | Surfaces, from the strongest to the quietest |
| `bad` | Failed, or something that deletes |

The app is black, so that the scene is the brightest thing on the page. The bars are pure black, panels are a step lighter, and the stage is lit from the floor. Its greys are almost neutral, so they do not tint how a scene looks. Jade and coral come from the lotus pond and the roof of the demo scene. Light is a choice on the Computer page and in the top bar, with a little green in its greys. All tokens are in `frontend/src/index.css`, once for the light and once for the dark theme. Text has a contrast of at least 4.5 to 1.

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
