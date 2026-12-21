# Art assets

## Kenney — CC0 1.0 Universal (public domain)

The files under `public/art/` are from Kenney's free asset packs. Every pack is released
under [CC0 1.0 Universal](http://creativecommons.org/publicdomain/zero/1.0/): free for
personal and commercial use, credit appreciated but not required.

| Pack                            | Files                                       | Source                                                                                            |
| ------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Platformer graphics (Ice World) | `public/art/ice/*.png`                      | https://kenney.nl/assets/platformer-graphics-ice-world                                            |
| Platformer Pack Redux           | `public/art/forest/*.png`                   | https://kenney.nl/assets/platformer-pack-redux                                                    |
| Platformer Pack Redux           | `public/art/fire/*.png`                     | https://kenney.nl/assets/platformer-pack-redux                                                    |
| Platformer Characters 1         | `public/art/characters/*.png`               | https://kenney.nl/assets/platformer-characters                                                    |
| Platformer Characters 1         | `public/art/characters/female/*.png`        | https://kenney.nl/assets/platformer-characters                                                    |
| Platformer Characters 1         | `public/art/characters/adventurer/*.png`    | https://kenney.nl/assets/platformer-characters                                                    |
| Animated Characters 1 and 2     | `public/art/characters/3d/{fire,ice}/*.png` | https://kenney.nl/assets/animated-characters-1 and https://kenney.nl/assets/animated-characters-2 |

Ice World tiles are 70x70 px; Redux tiles are 128x128 px; character poses are 80x110 px.
Sprites are recoloured at runtime (the player's green shirt `#2ecc71` is swapped for the
element colour), so the PNGs themselves are unmodified.

`characters/female/` and `characters/adventurer/` hold the full 16-pose sets of Platformer
Characters 1. Ten poses per character are loaded (`idle`, `stand`, `walk1`, `walk2`, `jump`,
`fall`, `skid`, `hurt`, `cheer1`, `cheer2`); the remaining six (`duck`, `slide`, `kick`, `back`,
`action1`, `action2`) are unused by the game but kept for completeness. Their shirts are
recoloured at runtime with `client/src/view/recolor.ts` (`recolorByKeyExcess`), which also
moves the anti-aliased edge pixels, so the PNGs stay as shipped.

`characters/3d/{fire,ice}/` are **not** part of any pack: they are 2D sprite strips pre-rendered
in Blender from the Kenney Animated Characters rig and skins (`skaterMaleA` for fire,
`criminalMaleA` for ice). Each animation (`idle`, `run`, `jump`, `fall`) is one horizontal strip
of 256x320 px frames with a transparent background; the matching `.json` holds the frame count,
fps and body alignment. The clothes were tinted towards the element colour at render time, so
no recolouring happens in the browser for these. They are derived CC0 work, same licence.
The Blender source project that renders these strips is kept at `assets/blender/characters-3d.blend`
(tracked with Git LFS), so the sprites can be regenerated if the rig or tint changes.

We downloaded these from the mirror `ETdoFresh/kenney.nl` because kenney.nl returns HTTP 403
to scripted clients. The licence text is reproduced below.

```
Platformer graphics (Ice World) by Kenney Vleugels (www.kenney.nl)

License (CC0)
http://creativecommons.org/publicdomain/zero/1.0/

You may use these graphics in personal and commercial projects.
Credit (Kenney or www.kenney.nl) would be nice but is not mandatory.
```

```
Platformer Characters 1
by Kenney Vleugels (Kenney.nl)

License (Creative Commons Zero, CC0)
http://creativecommons.org/publicdomain/zero/1.0/

You may use these assets in personal and commercial projects.
Credit (Kenney or www.kenney.nl) would be nice but is not mandatory.
```

```
Platformer Pack Redux
by Kenney Vleugels (Kenney.nl)

License (CC0)
http://creativecommons.org/publicdomain/zero/1.0/

You may use these graphics in personal and commercial projects.
Credit (Kenney or www.kenney.nl) would be nice but is not mandatory.
```

```
Animated Characters 1 and 2
by Kenney Vleugels (Kenney.nl)

License (CC0)
http://creativecommons.org/publicdomain/zero/1.0/

You may use these assets in personal and commercial projects.
Credit (Kenney or www.kenney.nl) would be nice but is not mandatory.
```
