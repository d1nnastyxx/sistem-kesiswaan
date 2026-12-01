#!/usr/bin/env bash
# Auto-Setup & Startup Kesiswaan-SMADA v4.0 (TS + Vite React + Auto-Fallback)
# Penggunaan:
#   bash setup-termux.sh             -> mode interaktif lengkap
#   bash setup-termux.sh --no-start  -> install + build saja (untuk PM2 / systemd / VPS)
set -euo pipefail

NO_START=0
for arg in "$@"; do
  case "$arg" in
    --no-start|--build-only) NO_START=1 ;;
  esac
done

PROJECT_DIR=""
unset ESBUILD_BINARY_PATH 2>/dev/null || true
export NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--max-old-space-size=2048"

echo "==========================================================="
echo "  AUTO-SETUP KESISWAAN-SMADA v4.0 (TERMUX / LINUX / AUTO)  "
echo "==========================================================="

# 1. CEK & INSTALL DEPENDENSI
install_pkg() {
  local pkg_termux="$1" pkg_apt="$2" pkg_brew="$3"
  if command -v pkg >/dev/null 2>&1; then
    pkg update -y && pkg install -y "$pkg_termux"
  elif command -v apt-get >/dev/null 2>&1; then
    sudo apt-get update && sudo apt-get install -y "$pkg_apt"
  elif command -v brew >/dev/null 2>&1; then
    brew install "$pkg_brew"
  else
    echo "[!] Package manager tidak dikenali. Install manual: $pkg_apt"
  fi
}

check_dep() {
  local cmd="$1" p_termux="$2" p_apt="$3" p_brew="$4"
  if ! command -v "$cmd" >/dev/null 2>&1; then
    if [ "$NO_START" -eq 1 ]; then
      echo "[!] '$cmd' belum terpasang."
      [ "$cmd" = "node" ] && exit 1
      return
    fi
    read -r -p "[!] '$cmd' belum terpasang. Install sekarang? (Y/n): " ans
    if [[ ! "$ans" =~ ^[Nn]$ ]]; then
      install_pkg "$p_termux" "$p_apt" "$p_brew" || echo "[!] Gagal install $cmd, melanjutkan..."
    fi
  else
    echo "[OK] $cmd sudah terpasang."
  fi
}

echo ""
echo "--- [1/4] Cek Dependensi ---"
check_dep "node" "nodejs-lts" "nodejs npm" "node"
check_dep "git" "git" "git" "git"
check_dep "unzip" "unzip" "unzip" "unzip"
check_dep "7z" "p7zip" "p7zip-full" "p7zip"

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "[!] Node.js atau npm wajib terpasang untuk melanjutkan."
  exit 1
fi

NODE_VER="$(node --version)"
NODE_MAJOR="$(printf '%s' "$NODE_VER" | sed 's/^v//' | cut -d. -f1)"
echo "[i] Node.js: $NODE_VER | npm: $(npm --version)"
if [ "$NODE_MAJOR" -lt 22 ]; then
  echo "[!] Versi Node.js minimal adalah v22.5+ (untuk built-in node:sqlite tanpa kompilasi native; terdeteksi $NODE_VER)."
  exit 1
fi

# 2. CARI FOLDER PROJECT ATAU ARSIP
echo ""
echo "--- [2/4] Mencari Direktori / Arsip Project ---"

is_valid_project() {
  [ -f "$1/package.json" ] && [ -d "$1/api" ] && { [ -f "$1/server.ts" ] || [ -f "$1/server.js" ]; }
}

SEARCH_DIRS=("$PWD" "$HOME/kesiswaan-smada" "$HOME/absensi-smada" "/sdcard/kesiswaan-smada" "/sdcard/absensi-smada")
for d in "${SEARCH_DIRS[@]}"; do
  if is_valid_project "$d"; then
    PROJECT_DIR="$d"
    echo "[OK] Folder project ditemukan: $PROJECT_DIR"
    break
  fi
done

if [ -z "$PROJECT_DIR" ] && [ "$NO_START" -eq 0 ]; then
  echo "[i] Folder project belum ditemukan. Mencari file arsip (.zip/.rar/.7z/.tar.gz)..."
  ARCHIVE_FOUND=$(find "$PWD" "$HOME" /sdcard/Download /sdcard -maxdepth 2 -type f \
    \( -iname "*kesiswaan*.zip" -o -iname "*absensi*.zip" -o -iname "*kesiswaan*.rar" -o -iname "*absensi*.rar" -o -iname "*kesiswaan*.7z" -o -iname "*absensi*.7z" -o -iname "*kesiswaan*.tar.gz" \) \
    2>/dev/null | head -n 1 || true)

  if [ -n "$ARCHIVE_FOUND" ]; then
    echo "[+] Arsip ditemukan: $ARCHIVE_FOUND"
    read -r -p "Ekstrak arsip ini sekarang? (Y/n): " do_ext
    if [[ ! "$do_ext" =~ ^[Nn]$ ]]; then
      echo "Pilih lokasi ekstrak:"
      echo "  1) Internal ($HOME/kesiswaan-smada) [WAJIB untuk Vite & npm di Termux]"
      echo "  2) Di folder yang sama ($(dirname "$ARCHIVE_FOUND")/kesiswaan-smada)"
      echo "  3) Custom folder"
      read -r -p "Pilihan [1/2/3]: " ext_opt
      case "$ext_opt" in
        1) DEST_DIR="$HOME/kesiswaan-smada" ;;
        2) DEST_DIR="$(dirname "$ARCHIVE_FOUND")/kesiswaan-smada" ;;
        3) read -r -p "Masukkan path folder tujuan: " DEST_DIR ;;
        *) DEST_DIR="$HOME/kesiswaan-smada" ;;
      esac

      mkdir -p "$DEST_DIR"
      case "$ARCHIVE_FOUND" in
        *.zip) unzip -o "$ARCHIVE_FOUND" -d "$DEST_DIR" ;;
        *.tar.gz|*.tgz) tar -xzf "$ARCHIVE_FOUND" -C "$DEST_DIR" ;;
        *.rar|*.7z)
          command -v 7z >/dev/null 2>&1 && 7z x "$ARCHIVE_FOUND" -o"$DEST_DIR" -y || { echo "[!] Butuh p7zip."; exit 1; } ;;
      esac

      if is_valid_project "$DEST_DIR"; then
        PROJECT_DIR="$DEST_DIR"
      else
        SUB=$(find "$DEST_DIR" -maxdepth 2 \( -name "server.ts" -o -name "server.js" \) -exec dirname {} \; | head -n 1 || true)
        PROJECT_DIR="${SUB:-$DEST_DIR}"
      fi
      echo "[OK] Berhasil diekstrak ke: $PROJECT_DIR"
    fi
  fi
fi

while [ -z "$PROJECT_DIR" ] || [ ! -d "$PROJECT_DIR" ]; do
  [ "$NO_START" -eq 1 ] && { echo "[!] Folder project tidak ditemukan."; exit 1; }
  read -r -p "Masukkan path folder project secara manual: " PROJECT_DIR
done

cd "$PROJECT_DIR"
echo "[i] Direktori aktif: $PROJECT_DIR"
if [[ "$PROJECT_DIR" == /sdcard* ]] || [[ "$PROJECT_DIR" == /storage/* ]]; then
  echo "[!] PERINGATAN: Project ada di /sdcard. Pindahkan ke \$HOME agar npm & Vite tidak error permission."
fi

# === FUNGSI AUTO-RECOVERY (NPM INSTALL & BUILD) ===
safe_npm_install() {
  local target_dir="${1:-.}"
  local prefix_args=()
  [ "$target_dir" != "." ] && prefix_args=(--prefix "$target_dir")

  echo "[*] Menjalankan npm install (${target_dir})..."
  if npm "${prefix_args[@]}" install; then
    return 0
  fi

  echo "[!] npm install gagal. Fallback 1: mencoba --legacy-peer-deps..."
  if npm "${prefix_args[@]}" install --legacy-peer-deps; then
    return 0
  fi

  echo "[!] Masih gagal. Fallback 2: bersihkan cache npm & ulangi..."
  npm cache clean --force || true
  npm "${prefix_args[@]}" install --legacy-peer-deps --no-audit
}

fix_esbuild_termux() {
  if [ ! -f "frontend/node_modules/esbuild/package.json" ]; then
    return 1
  fi
  local esb_ver
  esb_ver=$(node -p "require('./frontend/node_modules/esbuild/package.json').version" 2>/dev/null || true)
  if [ -n "$esb_ver" ]; then
    echo "[*] Fallback esbuild: memasang @esbuild/android-arm64@${esb_ver} (tanpa ubah package.json)..."
    unset ESBUILD_BINARY_PATH 2>/dev/null || true
    npm --prefix frontend install --no-save "@esbuild/android-arm64@${esb_ver}" || true
  fi
}

safe_build() {
  local log_file="/sdcard/smada_build.log"
  unset ESBUILD_BINARY_PATH 2>/dev/null || true

  echo "[*] Menjalankan npm run build..."
  if npm run build 2>&1 | tee "$log_file"; then
    rm -f "$log_file"
    return 0
  fi

  echo ""
  echo "[!] Build gagal. Menganalisis error untuk auto-fallback..."

  # Kasus 1: Bentrok versi esbuild / binary android-arm64 hilang
  if grep -Eqi "does not match binary version|esbuild|The service was stopped|@esbuild/android-arm64" "$log_file"; then
    echo "[*] Terdeteksi kendala binary esbuild. Menjalankan perbaikan otomatis..."
    unset ESBUILD_BINARY_PATH 2>/dev/null || true
    if command -v pkg >/dev/null 2>&1; then
      fix_esbuild_termux
    else
      npm --prefix frontend rebuild esbuild || true
    fi
    if npm run build; then
      rm -f "$log_file"
      echo "[OK] Build berhasil setelah auto-fallback esbuild!"
      return 0
    fi
  fi

  # Kasus 2: Kehabisan memori (OOM)
  if grep -Eqi "heap out of memory|JavaScript heap|Allocation failed" "$log_file"; then
    echo "[*] Terdeteksi OOM. Menaikkan batas RAM ke 3072MB & ulangi build..."
    export NODE_OPTIONS="--max-old-space-size=3072"
    if npm run build; then
      rm -f "$log_file"
      echo "[OK] Build berhasil setelah menaikkan memori!"
      return 0
    fi
  fi

  # Kasus 3: Dependensi frontend belum lengkap
  if grep -Eqi "Cannot find module|vite: not found|tsc: not found" "$log_file"; then
    echo "[*] Terdeteksi modul hilang. Menjalankan ulang install dependensi..."
    safe_npm_install "."
    [ -f "frontend/package.json" ] && safe_npm_install "frontend"
    if npm run build; then
      rm -f "$log_file"
      echo "[OK] Build berhasil setelah reinstall modul!"
      return 0
    fi
  fi

  rm -f "$log_file"
  echo "[!] Build tetap gagal setelah semua fallback. Cek pesan error di atas."
  return 1
}

# 3. DEPENDENSI PROJECT, .env.local, SQLITE DATA DIR, MIGRASI & BUILD
echo ""
echo "--- [3/4] Dependensi Project, .env, Database SQLite & Build ---"

mkdir -p data
chmod 750 data 2>/dev/null || true

if [ ! -f ".env.local" ] && [ ! -f ".env" ]; then
  ENV_SRC=""
  [ -f ".env.example" ] && ENV_SRC=".env.example"
  [ -z "$ENV_SRC" ] && [ -f ".env.example.example" ] && ENV_SRC=".env.example.example"
  if [ -n "$ENV_SRC" ]; then
    cp "$ENV_SRC" ".env.local"
    echo "[!] .env.local dibuat dari $ENV_SRC (default DB_DRIVER=sqlite lokal, REDIS_ENABLED=false)."
    echo "    Silakan ganti ADMIN_PASS & DEVICE_KEY sebelum digunakan di jaringan sekolah."
    if [ "$NO_START" -eq 0 ] && command -v nano >/dev/null 2>&1; then
      read -r -p "Edit .env.local sekarang? (y/N): " do_env
      [[ "$do_env" =~ ^[Yy]$ ]] && nano .env.local
    fi
  fi
fi

if [ "$NO_START" -eq 1 ]; then
  safe_npm_install "."
  [ -f "frontend/package.json" ] && safe_npm_install "frontend"
  echo "[*] Menjalankan migrasi database (npm run db:migrate)..."
  npm run db:migrate || echo "[!] Migrasi gagal — periksa konfigurasi DB_DRIVER / DATABASE_URL di .env.local."
  safe_build
  echo "[OK] Setup, migrasi & build selesai. Jalankan server dengan: npm start"
  exit 0
fi

if [ ! -d "node_modules" ]; then
  read -r -p "[!] node_modules (root) belum ada. Install sekarang? (Y/n): " do_npm
  [[ ! "$do_npm" =~ ^[Nn]$ ]] && safe_npm_install "."
else
  echo "[OK] node_modules (root) sudah siap."
fi

if [ -f "frontend/package.json" ]; then
  if [ ! -d "frontend/node_modules" ]; then
    read -r -p "[!] frontend/node_modules belum ada. Install sekarang? (Y/n): " do_fe_npm
    [[ ! "$do_fe_npm" =~ ^[Nn]$ ]] && safe_npm_install "frontend"
  else
    echo "[OK] frontend/node_modules sudah siap."
  fi
fi

if [ ! -f "dist/server.js" ] || { [ -f "frontend/package.json" ] && [ ! -f "dist/client/index.html" ]; }; then
  read -r -p "[!] Build produksi belum lengkap. Jalankan auto-build sekarang? (Y/n): " do_build
  [[ ! "$do_build" =~ ^[Nn]$ ]] && (safe_build || true)
else
  echo "[OK] Build produksi (dist/server.js & dist/client) sudah siap."
fi

# 4. FUNGSI GITHUB AUTO-UPLOADER INTERAKTIF (gup)
setup_gup() {
  echo ""
  echo "=== Setup GitHub Auto-Uploader (gup) ==="
  read -r -p "Git Username (contoh: d1nnastyxx): " g_name
  read -r -p "Git Email: " g_email
  read -r -p "URL Repo GitHub (https://github.com/user/repo.git): " g_repo
  read -r -p "Branch default [main]: " g_branch
  read -r -p "Pesan commit default [Update project]: " g_msg

  g_branch="${g_branch:-main}"
  g_msg="${g_msg:-Update project}"

  cat << EOF > "$HOME/.gup.conf"
GIT_NAME="$g_name"
GIT_EMAIL="$g_email"
DEFAULT_BRANCH="$g_branch"
DEFAULT_MSG="$g_msg"
EOF

  cat << EOF > "$PROJECT_DIR/.gup.conf"
REPO_URL="$g_repo"
DEFAULT_BRANCH="$g_branch"
DEFAULT_MSG="$g_msg"
EOF

  BIN_DIR="${PREFIX:-$HOME/.local}/bin"
  mkdir -p "$BIN_DIR"

  cat << 'GUP_BIN' > "$BIN_DIR/gup"
#!/usr/bin/env bash
[ -f "$HOME/.gup.conf" ] && source "$HOME/.gup.conf"
[ -f "./.gup.conf" ] && source "./.gup.conf"
DIR="$(pwd)"
BRANCH="${DEFAULT_BRANCH:-main}"
git config --global --add safe.directory "$DIR" 2>/dev/null || true
git config --global credential.helper store 2>/dev/null || true
[ -n "${GIT_NAME:-}" ] && git config --global user.name "$GIT_NAME"
[ -n "${GIT_EMAIL:-}" ] && git config --global user.email "$GIT_EMAIL"

if [ ! -f ".gitignore" ]; then
  printf "node_modules/\nfrontend/node_modules/\ndist/\n.cache/\ncoverage/\ntmp/\ndata/\n*.db\n*.db-wal\n*.db-shm\n*.sqlite\n*.sqlite3\n*.sqlite-wal\n*.sqlite-shm\n.env\n.env.local\n.env.*.local\n.vercel/\n.netlify/\n.gup.conf\n.gup.json\n*.zip\n*.rar\n*.7z\n*.tar.gz\n*.tgz\n.DS_Store\nThumbs.db\n*.log\n" > .gitignore
fi

if [ ! -d ".git" ] || ! git remote get-url origin >/dev/null 2>&1; then
  [ -z "${REPO_URL:-}" ] && read -r -p "URL Repo GitHub: " REPO_URL
  [ ! -d ".git" ] && git init
  git branch -M "$BRANCH"
  git remote remove origin 2>/dev/null || true
  git remote add origin "$REPO_URL"
  git add -A
  git commit -m "${1:-Initial commit}" || true
  git push -u origin "$BRANCH" || git push -u origin "$BRANCH" --force
else
  git rm -r --cached node_modules frontend/node_modules dist data .env .env.local .vercel .netlify .gup.conf .gup.json 2>/dev/null || true
  MSG="${1:-}"
  if [ -z "$MSG" ]; then
    read -r -p "Pesan commit [Enter = ${DEFAULT_MSG:-Update}]: " MSG
    MSG="${MSG:-${DEFAULT_MSG:-Update}}"
  fi
  git add -A
  git diff --cached --quiet && echo "[i] Tidak ada perubahan." && exit 0
  git commit -m "$MSG"
  if ! git push origin "$BRANCH"; then
    echo "[!] Push ditolak (remote lebih baru). Mencoba pull --rebase lalu push ulang..."
    git pull --rebase origin "$BRANCH" && git push origin "$BRANCH"
  fi
fi
GUP_BIN
  chmod +x "$BIN_DIR/gup"
  echo "[OK] Perintah 'gup' terpasang di $BIN_DIR/gup!"
}

# 5. FUNGSI ARSIP PROJECT BERSIH (.zip)
is_dir_writable() {
  local dir_path="$1"
  [ -d "$dir_path" ] || return 1
  local probe_file="${dir_path%/}/.smada_write_test_$$"
  if touch "$probe_file" 2>/dev/null; then
    rm -f "$probe_file" 2>/dev/null || true
    return 0
  fi
  return 1
}

archive_project() {
  local abs_project_dir parent_dir proj_name app_ver timestamp base_name
  abs_project_dir="$(cd "$PROJECT_DIR" && pwd)"
  parent_dir="$(dirname "$abs_project_dir")"
  proj_name="$(basename "$abs_project_dir")"

  app_ver=""
  if [ -f "$abs_project_dir/package.json" ] && command -v node >/dev/null 2>&1; then
    app_ver="$(node -e "try{const v=String(require(process.argv[1]).version||'').trim();console.log(v.replace(/\.0$/,''));}catch{}" "$abs_project_dir/package.json" 2>/dev/null || true)"
  fi
  if [ -z "$app_ver" ] && [ -f "$abs_project_dir/package.json" ]; then
    app_ver="$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$abs_project_dir/package.json" | head -n 1 | sed 's/\.0$//' || true)"
  fi
  app_ver="${app_ver:-4.0}"

  timestamp="$(date +%Y%m%d-%H%M)"
  base_name="kesiswaan-smada-v${app_ver}-${timestamp}"

  local sdcard_ok=0
  if is_dir_writable "/sdcard"; then
    sdcard_ok=1
  fi

  echo ""
  echo "=== Arsipkan Project Bersih (.zip) ==="
  echo "Nama arsip : ${base_name}.zip"
  echo "Root folder: ${proj_name}/"
  echo ""
  echo "Pilih lokasi simpan arsip:"
  if [ "$sdcard_ok" -eq 1 ]; then
    echo "  1) Root (/sdcard)"
  else
    echo "  1) Root (/sdcard tidak dapat ditulis -> fallback ke $HOME)"
  fi
  echo "  2) Folder yang sama ($abs_project_dir)"
  echo "  3) Custom folder (masukkan path manual)"
  echo "  0) Batal"
  read -r -p "Pilihan [1/2/3/0]: " loc_opt

  local out_dir=""
  case "$loc_opt" in
    1)
      if [ "$sdcard_ok" -eq 1 ]; then
        out_dir="/sdcard"
      else
        echo "[i] /sdcard belum dapat diakses (jalankan termux-setup-storage jika perlu). Fallback otomatis ke: $HOME"
        out_dir="$HOME"
      fi
      ;;
    2)
      out_dir="$abs_project_dir"
      ;;
    3)
      read -r -p "Masukkan path folder tujuan: " custom_dir
      custom_dir="$(printf '%s' "$custom_dir" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')"
      custom_dir="${custom_dir#\"}"
      custom_dir="${custom_dir%\"}"
      custom_dir="${custom_dir#\'}"
      custom_dir="${custom_dir%\'}"
      if [ -z "$custom_dir" ]; then
        echo "[!] Path folder tujuan tidak boleh kosong."
        return 1
      fi
      case "$custom_dir" in
        "~") custom_dir="$HOME" ;;
        "~/"*) custom_dir="$HOME/${custom_dir#~/}" ;;
      esac
      if [ ! -d "$custom_dir" ]; then
        if ! mkdir -p "$custom_dir" 2>/dev/null; then
          echo "[!] Gagal membuat folder tujuan: $custom_dir"
          return 1
        fi
      fi
      out_dir="$(cd "$custom_dir" && pwd)"
      ;;
    0)
      echo "[i] Pengarsipan dibatalkan."
      return 0
      ;;
    *)
      echo "[!] Pilihan lokasi tidak valid."
      return 1
      ;;
  esac

  if ! is_dir_writable "$out_dir"; then
    echo "[!] Folder tujuan tidak memiliki izin tulis: $out_dir"
    return 1
  fi

  # Pastikan dependensi zip tersedia (tawarkan install otomatis, lalu fallback ke 7z atau tar)
  if ! command -v zip >/dev/null 2>&1; then
    read -r -p "[!] 'zip' belum terpasang. Install otomatis sekarang? (Y/n): " ans_zip
    if [[ ! "$ans_zip" =~ ^[Nn]$ ]]; then
      install_pkg "zip" "zip" "zip" || echo "[!] Gagal install zip, mencoba jalur fallback..."
    fi
  fi

  local out_file=""
  local archive_tool=""
  if command -v zip >/dev/null 2>&1; then
    archive_tool="zip"
    out_file="${out_dir%/}/${base_name}.zip"
  elif command -v 7z >/dev/null 2>&1; then
    archive_tool="7z"
    out_file="${out_dir%/}/${base_name}.zip"
    echo "[i] 'zip' tidak tersedia. Menggunakan fallback: 7z a -tzip"
  elif command -v tar >/dev/null 2>&1; then
    archive_tool="tar"
    out_file="${out_dir%/}/${base_name}.tar.gz"
    echo "[i] 'zip' dan '7z' tidak tersedia. Menggunakan fallback terakhir: tar -czf (.tar.gz)"
  else
    echo "[!] Tidak ada tool arsip (zip, 7z, atau tar) yang tersedia."
    return 1
  fi

  rm -f "$out_file" 2>/dev/null || true
  echo "[*] Membuat arsip bersih ke: $out_file ..."

  local archive_ok=0
  case "$archive_tool" in
    zip)
      if (
        cd "$parent_dir" && zip -r -q "$out_file" "$proj_name" \
          -x "$proj_name/node_modules" "$proj_name/node_modules/*" "*/node_modules" "*/node_modules/*" \
          -x "$proj_name/dist" "$proj_name/dist/*" "*/dist" "*/dist/*" \
          -x "$proj_name/data" "$proj_name/data/*" "*/data" "*/data/*" \
          -x "$proj_name/.git" "$proj_name/.git/*" "*/.git" "*/.git/*" \
          -x "$proj_name/.vercel" "$proj_name/.vercel/*" "*/.vercel" "*/.vercel/*" \
          -x "$proj_name/.netlify" "$proj_name/.netlify/*" "*/.netlify" "*/.netlify/*" \
          -x "$proj_name/.cache" "$proj_name/.cache/*" "*/.cache" "*/.cache/*" \
          -x "$proj_name/coverage" "$proj_name/coverage/*" "*/coverage" "*/coverage/*" \
          -x "$proj_name/tmp" "$proj_name/tmp/*" "*/tmp" "*/tmp/*" \
          -x "*.db" "*.db-wal" "*.db-shm" "*.sqlite" "*.sqlite3" "*.sqlite-wal" "*.sqlite-shm" \
          -x "$proj_name/.env" "*/.env" \
          -x "$proj_name/.env.local" "*/.env.local" \
          -x "$proj_name/.env.*.local" "*/.env.*.local" \
          -x "$proj_name/.gup.conf" "*/.gup.conf" \
          -x "$proj_name/.gup.json" "*/.gup.json" \
          -x "*.zip" "*.rar" "*.7z" "*.tar.gz" "*.tgz" \
          -x ".DS_Store" "*/.DS_Store" "Thumbs.db" "*/Thumbs.db" "*.log"
      ); then
        archive_ok=1
      fi
      ;;
    7z)
      if (
        cd "$parent_dir" && 7z a -tzip "$out_file" "$proj_name" \
          -xr'!node_modules' -xr'!dist' -xr'!data' -xr'!.git' -xr'!.vercel' -xr'!.netlify' \
          -xr'!.cache' -xr'!coverage' -xr'!tmp' \
          -xr'!*.db' -xr'!*.db-wal' -xr'!*.db-shm' -xr'!*.sqlite' -xr'!*.sqlite3' -xr'!*.sqlite-wal' -xr'!*.sqlite-shm' \
          -xr'!.env' -xr'!.env.local' -xr'!.env.*.local' -xr'!.gup.conf' -xr'!.gup.json' \
          -xr'!*.zip' -xr'!*.rar' -xr'!*.7z' -xr'!*.tar.gz' -xr'!*.tgz' \
          -xr'!.DS_Store' -xr'!Thumbs.db' -xr'!*.log' >/dev/null
      ); then
        archive_ok=1
      fi
      ;;
    tar)
      if (
        cd "$parent_dir" && tar -czf "$out_file" \
          --exclude='node_modules' --exclude='dist' --exclude='data' \
          --exclude='.git' --exclude='.vercel' --exclude='.netlify' \
          --exclude='.cache' --exclude='coverage' --exclude='tmp' \
          --exclude='*.db' --exclude='*.db-wal' --exclude='*.db-shm' \
          --exclude='*.sqlite' --exclude='*.sqlite3' --exclude='*.sqlite-wal' --exclude='*.sqlite-shm' \
          --exclude='.env' --exclude='.env.local' --exclude='.env.*.local' \
          --exclude='.gup.conf' --exclude='.gup.json' \
          --exclude='*.zip' --exclude='*.rar' --exclude='*.7z' --exclude='*.tar.gz' --exclude='*.tgz' \
          --exclude='.DS_Store' --exclude='Thumbs.db' --exclude='*.log' \
          "$proj_name"
      ); then
        archive_ok=1
      fi
      ;;
  esac

  if [ "$archive_ok" -ne 1 ] || [ ! -f "$out_file" ]; then
    rm -f "$out_file" 2>/dev/null || true
    echo "[!] Gagal membuat arsip proyek."
    return 1
  fi

  echo "[OK] Arsip berhasil dibuat:"
  ls -lh "$out_file"

  # Verifikasi otomatis isi arsip
  local list_output=""
  if [ "$archive_tool" = "tar" ]; then
    list_output="$(tar -tzf "$out_file" 2>/dev/null || true)"
  elif command -v zipinfo >/dev/null 2>&1; then
    list_output="$(zipinfo -1 "$out_file" 2>/dev/null || true)"
  elif command -v unzip >/dev/null 2>&1; then
    list_output="$(unzip -Z1 "$out_file" 2>/dev/null || unzip -l "$out_file" 2>/dev/null | awk 'NR>3 {lines[NR]=$0} END {for (i=4; i<=NR-2; i++) {sub(/^[[:space:]]*[0-9]+[[:space:]]+[^[:space:]]+[[:space:]]+[^[:space:]]+[[:space:]]+/, "", lines[i]); if (lines[i] != "") print lines[i]}}' || true)"
  elif command -v 7z >/dev/null 2>&1; then
    list_output="$(7z l -slt "$out_file" 2>/dev/null | sed -n 's/^Path = //p' | tail -n +2 || true)"
  fi

  if [ -n "$list_output" ]; then
    local total_entries forbidden_hits forbidden_regex
    total_entries="$(printf '%s\n' "$list_output" | grep -cv '/$' || true)"
    forbidden_regex='(^|/)(node_modules|dist|data|\.git|\.vercel|\.netlify|\.cache|coverage|tmp)(/|$)|(^|/)(\.env|\.env\.local|\.env\.[^/]+\.local|\.gup\.conf|\.gup\.json|\.DS_Store|Thumbs\.db)$|\.(db|db-wal|db-shm|sqlite|sqlite3|sqlite-wal|sqlite-shm|zip|rar|7z|tar\.gz|tgz|log)$'
    forbidden_hits="$(printf '%s\n' "$list_output" | grep -E "$forbidden_regex" || true)"
    if [ -n "$forbidden_hits" ]; then
      echo "[!] PERINGATAN: Ditemukan entri terlarang di dalam arsip:"
      printf '%s\n' "$forbidden_hits" | head -n 20
      return 1
    else
      echo "[OK] Verifikasi isi arsip bersih (${total_entries} file, 0 file/folder terlarang)."
    fi
  else
    echo "[i] Verifikasi daftar isi dilewati (zipinfo/unzip tidak tersedia)."
  fi
}

# MENU INTERAKTIF UTAMA (Anti-Exit saat sub-command error)
while true; do
  echo ""
  echo "--- [4/4] Menu Kontrol Project (v4.0 TS + Vite React) ---"
  echo "  1) Mode Development (Backend + Vite HMR: npm run dev)"
  echo "  2) Build Penuh (Auto-Fallback) & Jalankan Produksi"
  echo "  3) Build Backend Saja & Jalankan (cepat jika cuma edit api/*.ts)"
  echo "  4) Jalankan Server Produksi Langsung (npm start)"
  echo "  5) Typecheck (Backend + Frontend) & Automated Tests"
  echo "  6) Edit Konfigurasi (.env.local)"
  echo "  7) Jalankan Migrasi Database (npm run db:migrate)"
  echo "  8) Setup / Konfigurasi GitHub Uploader (gup)"
  echo "  9) Push Update ke GitHub Sekarang (gup)"
  echo " 10) Arsipkan Project (.zip bersih)"
  echo "  0) Keluar"
  read -r -p "Pilih menu [0-10]: " menu

  case "$menu" in
    1) npm run dev || echo "[!] Mode dev berhenti." ;;
    2) npm run db:migrate && safe_build && (npm start || true) ;;
    3) (npm run build:backend && npm start) || echo "[!] Gagal build/start backend." ;;
    4) npm start || echo "[!] Server berhenti." ;;
    5) (npm run typecheck && npm run typecheck:frontend && npm test) || echo "[!] Ada test/typecheck yang gagal." ;;
    6) nano .env.local || vi .env.local ;;
    7) npm run db:migrate || echo "[!] Migrasi database gagal." ;;
    8) setup_gup ;;
    9) command -v gup >/dev/null 2>&1 && (gup || true) || echo "[!] Jalankan menu 8 dulu untuk setup gup." ;;
    10) archive_project || echo "[!] Pengarsipan tidak selesai." ;;
    0) echo "Selesai."; exit 0 ;;
    *) echo "Pilihan tidak valid." ;;
  esac
done
