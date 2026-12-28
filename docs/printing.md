# 3D printing: design proposal

Status: proposal. Built so far: the viewer exports a model as 3MF or STL with a size in millimetres, and says whether its shape is closed. It extends the app from "photos to a model" to "photos to a printed object", with an AI agent that can prepare a print but not start one.

## How print tools work today

Web tools and slicers follow much the same steps ([printpal.io](https://printpal.io/wiki/preparing-ai-models-for-3d-printing), [ourcodeworld.com](https://ourcodeworld.com/articles/read/4679/from-image-to-printable-stl-ai-to-3d-print-validation-workflow), [tripo3d.ai](https://www.tripo3d.ai/blog/print-ready-watertight-mesh)):

1. Make the model
2. Repair it: closed surface, no loose parts
3. Set the real size, and check thin parts. One guide advises at least about 1.2 mm
4. Orient it and add supports
5. Slice it into G-code for one printer and one material
6. Preview the layers, time and material
7. Print, and watch the first layers

The preview is a replay of the path the nozzle will take. It shows missing supports, gaps and thin walls. It does not simulate heat, warping or adhesion, so a good preview does not guarantee a good print.

## Flow

```mermaid
flowchart LR
    Model["model.glb"] --> Check["Check and repair"] --> Size["Size in mm,<br/>orientation"] --> Slice["Slice"] --> Preview["Preview:<br/>layers, time, warnings"]
    Preview --> Approve{"Person approves<br/>this exact file"}
    Approve -->|yes| Printer
    Approve -->|no| Size
    Printer --> Watch["Progress, pause, stop"]
```

## Parts

These follow the same pattern as the trainers: small interfaces in `domain/ports.py`, detected in one place.

| Interface | Does | First version |
| --- | --- | --- |
| `PrintChecker` | Closed surface, thin walls, size against the bed | trimesh |
| `Slicer` | STL and profile to G-code, time and material | OrcaSlicer or PrusaSlicer from the command line, as a process |
| `Printer` | Status, upload, start, pause, stop | A simulated printer, then Moonraker |
| `Approvals` | One approval for one file on one printer | Record on disk |

The **simulated printer** comes first. It accepts a G-code file, reports progress and can be told to fail, so the whole flow can be built and tested before buying anything.

The browser shows the preview by drawing the G-code with Three.js, with a slider for the layers.

## Agents and devices

Two patterns are common for connecting devices to AI agents:

- **A hub with an MCP server.** Home Assistant, for example, has a built-in one that exposes chosen devices as tools ([chatforest.com](https://chatforest.com/guides/best-iot-mcp-servers/), [offlineprotocol.com](https://www.offlineprotocol.com/learning/industry/can-ai-agents-control-devices-locally)). There are also bridges for any MQTT broker ([mqtt-mcp](https://pypi.org/p/mqtt-mcp)).
- **A cloud gateway** that turns APIs into tools and checks a policy on each call.

For one printer beside one computer, the backend itself is the hub. A small MCP server on top of the same services gives an agent these tools:

| Tool | Effect | Approval |
| --- | --- | --- |
| `list_models`, `get_printer_status` | Reads | No |
| `check_model`, `prepare_print` | Creates files | No |
| `request_print` | Asks the person | Creates the request |
| `pause_print`, `stop_print` | Makes things safer | No |

There is deliberately no `start_print` tool.

## Safety rules

A printer has a heater above 200 °C and runs for hours, so these rules live in the backend, not in the agent's instructions:

1. **Only a person starts a print**, in the web app. The approval names the G-code by its hash, the printer and the material, works once and expires. If the file changes, it is void.
2. **Assume the agent can be tricked.** Text in a photo, file name or web page may contain instructions. The agent has its own key with only the tools above.
3. **G-code is made here.** It is checked against the printer's size and temperature limits. Uploaded G-code is refused, and so are slicer profiles that run other programs after slicing.
4. **The printer stays on the local network**, reachable only from the backend. Its password never reaches the browser or the agent.
5. **Losing the connection never means "start again".** Commands have an id, so a repeated one has no effect.
6. **Everything is logged:** who asked, who approved, which file.

Stay near a running printer and have a smoke detector, whatever the software does.

## Choosing a printer

What matters for this app is control over the local network with an open interface.

| Family | Local control | Notes |
| --- | --- | --- |
| Klipper with Moonraker, for example Sovol | Open HTTP API made for this | The best match for the first adapter |
| Prusa | PrusaLink on the printer. A self-hosted Prusa Connect was announced as a beta in November 2026 | Well documented, costs more |
| Elegoo Centauri | Local interface, described as beta | Low price, enclosed |
| Bambu Lab | Needs LAN mode and developer mode, which turns off its cloud features | Easy to use, less open |

Sources: [printstash.org](https://www.printstash.org/en/blog/3d-printer-ecosystem-software-compatibility/), [firstprintcheck.com](https://firstprintcheck.com/comparisons/which-3d-printers-work-without-a-cloud-account-lan-or-usb-only/), [filamentfeed.com](https://filamentfeed.com/article/prusa-local-prusa-connect-self-hosted-server-november-2026). These are blogs, not the makers' documentation. Firmware changes often, so check the maker's page for the exact model before buying. Prefer an enclosed printer, and one large enough for what you want: a full-size guitar body has to be printed in parts on any common machine.

## Order of work

1. Check, size and STL export
2. Slicing and the layer preview
3. Simulated printer, approvals and progress
4. MCP server for agents
5. The adapter for the printer you buy
