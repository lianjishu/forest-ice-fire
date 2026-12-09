# Fonts

## Self-hosted subsets — SIL Open Font License 1.1

The files under `public/fonts/` are subsets of open-source fonts, self-hosted so the lobby does
not depend on a third-party font CDN. Each file contains only the characters the UI renders,
so the whole set is about 400 KB instead of the tens of megabytes the full CJK families need.

| Files                          | Family         | Source package               |
| ------------------------------ | -------------- | ---------------------------- |
| `public/fonts/serif-500.woff2` | Noto Serif SC  | `@fontsource/noto-serif-sc`  |
| `public/fonts/serif-700.woff2` | Noto Serif SC  | `@fontsource/noto-serif-sc`  |
| `public/fonts/serif-900.woff2` | Noto Serif SC  | `@fontsource/noto-serif-sc`  |
| `public/fonts/sans-400.woff2`  | Noto Sans SC   | `@fontsource/noto-sans-sc`   |
| `public/fonts/sans-500.woff2`  | Noto Sans SC   | `@fontsource/noto-sans-sc`   |
| `public/fonts/sans-700.woff2`  | Noto Sans SC   | `@fontsource/noto-sans-sc`   |
| `public/fonts/mono-500.woff2`  | JetBrains Mono | `@fontsource/jetbrains-mono` |
| `public/fonts/mono-700.woff2`  | JetBrains Mono | `@fontsource/jetbrains-mono` |

The subsets were produced with fontTools (`pyftsubset`), keeping printable ASCII plus the
characters the UI actually renders. They are declared in `client/src/style.css` under the
family names `FIF Serif`, `FIF Sans` and `FIF Mono`. Text outside the subset — for example a
nickname or room string that is not part of the shipped copy — falls back to the next family in
the stack (`Noto Serif SC` / `Noto Sans SC` / a system monospace).

All three families are licensed under the SIL Open Font License 1.1. The licence text is
reproduced below.

```
This Font Software is licensed under the SIL Open Font License,
Version 1.1.

This license is copied below, and is also available with a FAQ at:
http://scripts.sil.org/OFL

-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font
creation efforts of academic and linguistic communities, and to
provide a free and open framework in which fonts may be shared and
improved in partnership with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply to
any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software
components as distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to,
deleting, or substituting -- in part or in whole -- any of the
components of the Original Version, by changing formats or by porting
the Font Software to a new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed,
modify, redistribute, and sell modified and unmodified copies of the
Font Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components, in
Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the
corresponding Copyright Holder. This restriction only applies to the
primary font name as presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the
Font Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created using
the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
```
