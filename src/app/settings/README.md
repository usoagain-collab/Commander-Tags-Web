# Settings page (`src/app/settings/`)

One file per setting, placed in a section by `settings-groups.tsx` (`SettingsGroup`, `SettingsNav`). Put a new setting
in a group.

| File | Setting |
| --- | --- |
| `theme-setting.tsx`, `avatar-setting.tsx`, `name-setting.tsx` | Look, picture, name (call `refreshLook()` after saving) |
| `preview-setting.tsx`, `card-language-setting.tsx`, `price-setting.tsx`, `owned-printing-setting.tsx` | Card preview mode, card language, price source, use printings I own |
| `roles-setting.tsx`, `cutter-setting.tsx` | Default roles, Smart Cutter power user |
| `checkin-setting.tsx` | Monthly email on / off |
| `account-setting.tsx`, `account-actions.ts` | Download my data, delete account |

Most settings live in `profiles.tag_view` and save through `useTagViewPrefs`, which writes only changed keys.
