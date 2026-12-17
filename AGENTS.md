# Project rules

- Interim portraits (interim image rows and the profile's interim mode) are written only by the `interim-portrait` backend function; database triggers reject direct client writes. Why: own-school admin access and recorded consent are enforced in one place.
- Every screen picks the portrait to show with `resolveDisplayPortrait` in `src/lib/displayPortrait.ts`. Why: original artwork must take precedence over interim images identically everywhere.
