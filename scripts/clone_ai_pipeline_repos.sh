#!/usr/bin/env bash
set -euo pipefail

PULL_IF_EXISTS=0
if [[ "${1:-}" == "--pull-if-exists" ]]; then
  PULL_IF_EXISTS=1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
AI_PIPELINE_DIR="${REPO_ROOT}/ai_pipeline"
COLMAP_DIR="${AI_PIPELINE_DIR}/colmap"
GRUT_DIR="${AI_PIPELINE_DIR}/3dgrut"

clone_or_update_repo() {
  local name="$1"
  local url="$2"
  local target_dir="$3"
  local recursive="${4:-0}"

  if [[ ! -d "${target_dir}" ]]; then
    echo "Cloning ${name} into ${target_dir} ..."
    if [[ "${recursive}" -eq 1 ]]; then
      git clone --recursive "${url}" "${target_dir}"
    else
      git clone "${url}" "${target_dir}"
    fi
    return
  fi

  echo "${name} already exists at ${target_dir}"
  if [[ "${PULL_IF_EXISTS}" -eq 1 ]]; then
    echo "Pulling latest changes for ${name} ..."
    git -C "${target_dir}" pull --ff-only
  fi
}

if ! command -v git >/dev/null 2>&1; then
  echo "git was not found on PATH. Install Git first." >&2
  exit 1
fi

mkdir -p "${AI_PIPELINE_DIR}"

clone_or_update_repo "COLMAP" "https://github.com/colmap/colmap.git" "${COLMAP_DIR}"
clone_or_update_repo "3DGRUT" "https://github.com/nv-tlabs/3dgrut.git" "${GRUT_DIR}"

echo
echo "Done."
echo "COLMAP: ${COLMAP_DIR}"
echo "3DGRUT: ${GRUT_DIR}"
echo
echo "Tip: rerun with --pull-if-exists to update existing clones."
