// spminject.exe - start Spektrum Programmer with spmhook.dll loaded
// (or load it into an already running instance).
//
//   spminject.exe launch "C:\Program Files (x86)\Spektrum Programmer\SpmProgrammer.exe"
//   spminject.exe pid <pid>
//
// "launch" creates the process suspended and queues LoadLibraryW as an APC
// on its main thread, so the hook is in place before the app's own code
// runs (the import table is already resolved at that point).
// Build (x86): cl /O2 spminject.c

#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
#include <wchar.h>

static LPVOID put_path(HANDLE proc, const wchar_t *dll) {
  SIZE_T len = (wcslen(dll) + 1) * sizeof(wchar_t);
  LPVOID mem = VirtualAllocEx(proc, NULL, len, MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE);
  if (!mem || !WriteProcessMemory(proc, mem, dll, len, NULL)) return NULL;
  return mem;
}

int wmain(int argc, wchar_t **argv) {
  if (argc < 3) {
    fwprintf(stderr, L"usage: spminject launch <exe> | pid <pid>\n");
    return 2;
  }
  wchar_t dll[MAX_PATH];
  GetModuleFileNameW(NULL, dll, MAX_PATH);
  wchar_t *slash = wcsrchr(dll, L'\\');
  wcscpy_s(slash + 1, MAX_PATH - (slash + 1 - dll), L"spmhook.dll");
  if (GetFileAttributesW(dll) == INVALID_FILE_ATTRIBUTES) {
    fwprintf(stderr, L"missing %ls\n", dll);
    return 1;
  }
  FARPROC loadlib = GetProcAddress(GetModuleHandleW(L"kernel32.dll"), "LoadLibraryW");

  if (!wcscmp(argv[1], L"launch")) {
    wchar_t dir[MAX_PATH];
    wcscpy_s(dir, MAX_PATH, argv[2]);
    wchar_t *s = wcsrchr(dir, L'\\');
    if (s) *s = 0;
    STARTUPINFOW si = {sizeof si};
    PROCESS_INFORMATION pi;
    if (!CreateProcessW(argv[2], NULL, NULL, NULL, FALSE, CREATE_SUSPENDED, NULL, dir, &si, &pi)) {
      fwprintf(stderr, L"CreateProcess failed: %lu\n", GetLastError());
      return 1;
    }
    LPVOID mem = put_path(pi.hProcess, dll);
    if (!mem || !QueueUserAPC((PAPCFUNC)loadlib, pi.hThread, (ULONG_PTR)mem)) {
      fwprintf(stderr, L"inject failed: %lu\n", GetLastError());
      TerminateProcess(pi.hProcess, 1);
      return 1;
    }
    ResumeThread(pi.hThread);
    wprintf(L"started pid %lu with hook\n", pi.dwProcessId);
    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);
    return 0;
  }
  if (!wcscmp(argv[1], L"pid")) {
    DWORD pid = (DWORD)_wtoi(argv[2]);
    HANDLE proc = OpenProcess(PROCESS_ALL_ACCESS, FALSE, pid);
    if (!proc) { fwprintf(stderr, L"OpenProcess failed: %lu\n", GetLastError()); return 1; }
    LPVOID mem = put_path(proc, dll);
    HANDLE th = mem ? CreateRemoteThread(proc, NULL, 0, (LPTHREAD_START_ROUTINE)loadlib, mem, 0, NULL) : NULL;
    if (!th) { fwprintf(stderr, L"inject failed: %lu\n", GetLastError()); return 1; }
    WaitForSingleObject(th, 5000);
    wprintf(L"hook loaded into pid %lu\n", pid);
    return 0;
  }
  fwprintf(stderr, L"unknown mode\n");
  return 2;
}
