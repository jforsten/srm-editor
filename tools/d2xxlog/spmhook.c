// spmhook.dll - logs the D2XX (ftd2xx.dll) calls Spektrum Programmer makes,
// for protocol reverse-engineering. Loaded into the app by spminject.exe.
// It patches the app's import table entries for ftd2xx.dll; every call is
// passed straight through to the real driver and logged.
//
// Log: %SPMHOOK_LOG% or %USERPROFILE%\Documents\vue\srm-captures\d2xx_<date>_<time>.log
// Lines:  <ms since start> <function> <args> -> <status> [hex data]
//
// Build (x86): cl /LD /O2 spmhook.c /link /OUT:spmhook.dll

#define WIN32_LEAN_AND_MEAN
#define _CRT_SECURE_NO_WARNINGS
#include <windows.h>
#include <share.h>
#include <stdio.h>
#include <string.h>

typedef ULONG FT_STATUS;
typedef PVOID FT_HANDLE;

static CRITICAL_SECTION g_lock;
static FILE *g_log;
static LARGE_INTEGER g_freq, g_t0;

static double now_ms(void) {
  LARGE_INTEGER t;
  QueryPerformanceCounter(&t);
  return (double)(t.QuadPart - g_t0.QuadPart) * 1000.0 / (double)g_freq.QuadPart;
}

static void logf_(const char *fmt, ...) {
  if (!g_log) return;
  va_list ap;
  EnterCriticalSection(&g_lock);
  fprintf(g_log, "%10.3f ", now_ms());
  va_start(ap, fmt);
  vfprintf(g_log, fmt, ap);
  va_end(ap);
  fflush(g_log);
  LeaveCriticalSection(&g_lock);
}

static void loghex(const char *fn, FT_HANDLE h, const unsigned char *p, DWORD n, FT_STATUS st, DWORD req) {
  if (!g_log) return;
  EnterCriticalSection(&g_lock);
  fprintf(g_log, "%10.3f %s h=%p req=%lu n=%lu -> %lu :", now_ms(), fn, h, req, n, st);
  for (DWORD i = 0; i < n; i++) fprintf(g_log, " %02x", p[i]);
  fputc('\n', g_log);
  fflush(g_log);
  LeaveCriticalSection(&g_lock);
}

// real functions
static FT_STATUS (WINAPI *r_OpenEx)(PVOID, DWORD, FT_HANDLE *);
static FT_STATUS (WINAPI *r_Close)(FT_HANDLE);
static FT_STATUS (WINAPI *r_Read)(FT_HANDLE, LPVOID, DWORD, LPDWORD);
static FT_STATUS (WINAPI *r_Write)(FT_HANDLE, LPVOID, DWORD, LPDWORD);
static FT_STATUS (WINAPI *r_SetBaudRate)(FT_HANDLE, ULONG);
static FT_STATUS (WINAPI *r_SetDataCharacteristics)(FT_HANDLE, UCHAR, UCHAR, UCHAR);
static FT_STATUS (WINAPI *r_SetFlowControl)(FT_HANDLE, USHORT, UCHAR, UCHAR);
static FT_STATUS (WINAPI *r_SetLatencyTimer)(FT_HANDLE, UCHAR);
static FT_STATUS (WINAPI *r_SetBitMode)(FT_HANDLE, UCHAR, UCHAR);
static FT_STATUS (WINAPI *r_SetEventNotification)(FT_HANDLE, DWORD, PVOID);
static FT_STATUS (WINAPI *r_CreateDeviceInfoList)(LPDWORD);
static FT_STATUS (WINAPI *r_GetDeviceInfoList)(PVOID, LPDWORD);
static FT_STATUS (WINAPI *r_GetQueueStatus)(FT_HANDLE, DWORD *);

static FT_STATUS WINAPI h_OpenEx(PVOID a, DWORD flags, FT_HANDLE *ph) {
  FT_STATUS st = r_OpenEx(a, flags, ph);
  if (flags & 3) logf_("FT_OpenEx '%s' flags=%lu -> %lu h=%p\n", (const char *)a, flags, st, ph ? *ph : 0);
  else logf_("FT_OpenEx loc=%p flags=%lu -> %lu h=%p\n", a, flags, st, ph ? *ph : 0);
  return st;
}
static FT_STATUS WINAPI h_Close(FT_HANDLE h) {
  FT_STATUS st = r_Close(h);
  logf_("FT_Close h=%p -> %lu\n", h, st);
  return st;
}
static FT_STATUS WINAPI h_Read(FT_HANDLE h, LPVOID buf, DWORD n, LPDWORD got) {
  FT_STATUS st = r_Read(h, buf, n, got);
  DWORD g = got ? *got : 0;
  if (g || st) loghex("RX", h, (const unsigned char *)buf, g, st, n);
  return st;
}
static FT_STATUS WINAPI h_Write(FT_HANDLE h, LPVOID buf, DWORD n, LPDWORD put) {
  FT_STATUS st = r_Write(h, buf, n, put);
  loghex("TX", h, (const unsigned char *)buf, n, st, put ? *put : 0);
  return st;
}
static FT_STATUS WINAPI h_SetBaudRate(FT_HANDLE h, ULONG b) {
  FT_STATUS st = r_SetBaudRate(h, b);
  logf_("FT_SetBaudRate h=%p %lu -> %lu\n", h, b, st);
  return st;
}
static FT_STATUS WINAPI h_SetDataCharacteristics(FT_HANDLE h, UCHAR bits, UCHAR stop, UCHAR par) {
  FT_STATUS st = r_SetDataCharacteristics(h, bits, stop, par);
  logf_("FT_SetDataCharacteristics h=%p bits=%u stop=%u parity=%u -> %lu\n", h, bits, stop, par, st);
  return st;
}
static FT_STATUS WINAPI h_SetFlowControl(FT_HANDLE h, USHORT f, UCHAR on, UCHAR off) {
  FT_STATUS st = r_SetFlowControl(h, f, on, off);
  logf_("FT_SetFlowControl h=%p flow=0x%x -> %lu\n", h, f, st);
  return st;
}
static FT_STATUS WINAPI h_SetLatencyTimer(FT_HANDLE h, UCHAR ms) {
  FT_STATUS st = r_SetLatencyTimer(h, ms);
  logf_("FT_SetLatencyTimer h=%p %u -> %lu\n", h, ms, st);
  return st;
}
static FT_STATUS WINAPI h_SetBitMode(FT_HANDLE h, UCHAR mask, UCHAR mode) {
  FT_STATUS st = r_SetBitMode(h, mask, mode);
  logf_("FT_SetBitMode h=%p mask=0x%02x mode=0x%02x -> %lu\n", h, mask, mode, st);
  return st;
}
static FT_STATUS WINAPI h_SetEventNotification(FT_HANDLE h, DWORD mask, PVOID ev) {
  FT_STATUS st = r_SetEventNotification(h, mask, ev);
  logf_("FT_SetEventNotification h=%p mask=0x%lx -> %lu\n", h, mask, st);
  return st;
}
static FT_STATUS WINAPI h_CreateDeviceInfoList(LPDWORD n) {
  FT_STATUS st = r_CreateDeviceInfoList(n);
  static DWORD last = 0xffffffff;
  if (n && *n != last) { logf_("FT_CreateDeviceInfoList -> %lu n=%lu\n", st, *n); last = *n; }
  return st;
}
static FT_STATUS WINAPI h_GetDeviceInfoList(PVOID list, LPDWORD n) {
  return r_GetDeviceInfoList(list, n);
}
static FT_STATUS WINAPI h_GetQueueStatus(FT_HANDLE h, DWORD *q) {
  return r_GetQueueStatus(h, q);
}

struct hook { WORD ordinal; void **real; void *hook; };
static struct hook g_hooks[] = {
  {27, (void **)&r_OpenEx, h_OpenEx},
  {2, (void **)&r_Close, h_Close},
  {3, (void **)&r_Read, h_Read},
  {4, (void **)&r_Write, h_Write},
  {7, (void **)&r_SetBaudRate, h_SetBaudRate},
  {8, (void **)&r_SetDataCharacteristics, h_SetDataCharacteristics},
  {9, (void **)&r_SetFlowControl, h_SetFlowControl},
  {29, (void **)&r_SetLatencyTimer, h_SetLatencyTimer},
  {31, (void **)&r_SetBitMode, h_SetBitMode},
  {19, (void **)&r_SetEventNotification, h_SetEventNotification},
  {70, (void **)&r_CreateDeviceInfoList, h_CreateDeviceInfoList},
  {71, (void **)&r_GetDeviceInfoList, h_GetDeviceInfoList},
  {18, (void **)&r_GetQueueStatus, h_GetQueueStatus},
};

static int patch_iat(void) {
  HMODULE exe = GetModuleHandleW(NULL);
  HMODULE ftd = GetModuleHandleA("ftd2xx.dll");
  if (!ftd) { logf_("ftd2xx.dll not loaded in process\n"); return 0; }
  int count = sizeof g_hooks / sizeof g_hooks[0], patched = 0;
  for (int i = 0; i < count; i++) *g_hooks[i].real = (void *)GetProcAddress(ftd, MAKEINTRESOURCEA(g_hooks[i].ordinal));
  BYTE *base = (BYTE *)exe;
  IMAGE_NT_HEADERS *nt = (IMAGE_NT_HEADERS *)(base + ((IMAGE_DOS_HEADER *)base)->e_lfanew);
  IMAGE_DATA_DIRECTORY dir = nt->OptionalHeader.DataDirectory[IMAGE_DIRECTORY_ENTRY_IMPORT];
  IMAGE_IMPORT_DESCRIPTOR *imp = (IMAGE_IMPORT_DESCRIPTOR *)(base + dir.VirtualAddress);
  for (; imp->Name; imp++) {
    if (_stricmp((const char *)(base + imp->Name), "ftd2xx.dll") != 0) continue;
    IMAGE_THUNK_DATA *t = (IMAGE_THUNK_DATA *)(base + imp->FirstThunk);
    for (; t->u1.Function; t++) {
      for (int i = 0; i < count; i++) {
        if (*g_hooks[i].real && (void *)t->u1.Function == *g_hooks[i].real) {
          DWORD old;
          VirtualProtect(&t->u1.Function, sizeof(void *), PAGE_READWRITE, &old);
          t->u1.Function = (ULONG_PTR)g_hooks[i].hook;
          VirtualProtect(&t->u1.Function, sizeof(void *), old, &old);
          patched++;
        }
      }
    }
  }
  return patched;
}

BOOL WINAPI DllMain(HINSTANCE inst, DWORD reason, LPVOID reserved) {
  (void)reserved;
  if (reason == DLL_PROCESS_ATTACH) {
    DisableThreadLibraryCalls(inst);
    InitializeCriticalSection(&g_lock);
    QueryPerformanceFrequency(&g_freq);
    QueryPerformanceCounter(&g_t0);
    char path[MAX_PATH];
    DWORD n = GetEnvironmentVariableA("SPMHOOK_LOG", path, MAX_PATH);
    if (n == 0 || n >= MAX_PATH) {
      char prof[MAX_PATH];
      SYSTEMTIME st;
      GetLocalTime(&st);
      GetEnvironmentVariableA("USERPROFILE", prof, MAX_PATH);
      _snprintf(path, MAX_PATH, "%s\\Documents\\vue\\srm-captures\\d2xx_%04d%02d%02d_%02d%02d%02d.log", prof,
                st.wYear, st.wMonth, st.wDay, st.wHour, st.wMinute, st.wSecond);
    }
    g_log = _fsopen(path, "a", _SH_DENYNO);
    SYSTEMTIME st;
    GetLocalTime(&st);
    logf_("spmhook loaded pid=%lu %02d:%02d:%02d.%03d\n", GetCurrentProcessId(), st.wHour, st.wMinute, st.wSecond, st.wMilliseconds);
    logf_("patched %d import entries\n", patch_iat());
  }
  return TRUE;
}
