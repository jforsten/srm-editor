# d2xxlog: log Spektrum Programmer's cable traffic

Reverse-engineering aid used to work out the protocol in
`docs/usb-protocol.md`. `spmhook.dll` is loaded into Spektrum Programmer and
patches its import table entries for `ftd2xx.dll`. Every call is passed
straight through to the real driver and logged: open, baud, bit mode,
every byte written and read, with timestamps. Spektrum Programmer's install
folder is not touched, and no administrator rights are needed.

Build (x86, Visual Studio developer prompt, `vcvars32.bat`):

```
cl /LD /O2 spmhook.c /link /OUT:spmhook.dll
cl /O2 spminject.c
```

Use (close Spektrum Programmer first):

```
spminject.exe launch "C:\Program Files (x86)\Spektrum Programmer\SpmProgrammer.exe"
node parse.mjs %USERPROFILE%\Documents\vue\srm-captures\d2xx_<date>_<time>.log
```

The log goes to `%SPMHOOK_LOG%`, or to
`%USERPROFILE%\Documents\vue\srm-captures\d2xx_<date>_<time>.log`.
`parse.mjs` removes the echo of each sent frame (the cable is single-wire
half duplex) and trims the zero padding. `spminject.exe pid <pid>` loads the
hook into an already running instance instead.
