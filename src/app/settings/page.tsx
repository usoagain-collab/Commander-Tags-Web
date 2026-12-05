import { redirect } from "next/navigation";
import { serverApi, getProfileLook, getCurrentUser } from "@/api/server";
import { readPreviewMode } from "@/lib/tags/layout-prefs";
import { DEFAULT_ROLE_TARGETS } from "@/core/roles";
import { readCustomRoles, readTargets, withoutBracketTargets } from "@/core/tags/role-settings";
import { AccountSetting } from "./account-setting";
import { AvatarSetting } from "./avatar-setting";
import { CheckinSetting } from "./checkin-setting";
import { CutterSetting } from "./cutter-setting";
import { NameSetting } from "./name-setting";
import { PreviewSetting } from "./preview-setting";
import { CardLanguageSetting } from "./card-language-setting";
import { readCardLang } from "@/core/deck/card-language";
import { RolesSetting } from "./roles-setting";
import { PriceSetting } from "./price-setting";
import { OwnedPrintingSetting } from "./owned-printing-setting";
import { readOwnedPrintings } from "@/core/deck/owned-printing";
import { readPriceSource } from "@/core/deck/store-prices";
import { ThemeSetting } from "./theme-setting";
import { SettingsGroup, SettingsNav } from "./settings-groups";

export const metadata = { title: "Settings · Deck Genome" };

export default async function SettingsPage() {
  const [api, user] = await Promise.all([serverApi(), getCurrentUser()]);
  if (!user) redirect("/login?next=/settings");

  const [{ data }, look, { data: auth }, checkin] = await Promise.all([
    api.profiles.settings(user.id),
    getProfileLook(),
    api.auth.user(),
    // Read on its own: before migration 0063 the column is missing and the switch stays hidden.
    api.profiles.checkinEmails(user.id),
  ]);
  const hasPassword = (auth.user?.identities ?? []).some((i) => i.provider === "email");

  const tagView = (data?.tag_view ?? {}) as Record<string, unknown>;

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <h1 className="display text-3xl">Settings</h1>
      <div className="mt-4 lg:grid lg:grid-cols-[11rem_minmax(0,1fr)] lg:gap-10">
        <SettingsNav />
        <div className="min-w-0 max-w-2xl">
          <SettingsGroup id="profile" title="Profile">
            <NameSetting userId={user.id} initial={look.name} />
            <AvatarSetting userId={user.id} name={look.name} initial={look.avatarUrl} />
          </SettingsGroup>
          <SettingsGroup id="look" title="Look">
            <ThemeSetting userId={user.id} initial={look.theme} />
            <PreviewSetting userId={user.id} initial={readPreviewMode(tagView)} />
            <CardLanguageSetting userId={user.id} initial={readCardLang(tagView)} />
          </SettingsGroup>
          <SettingsGroup id="deck-building" title="Deck building">
            <RolesSetting
              userId={user.id}
              initialTargets={withoutBracketTargets({ ...DEFAULT_ROLE_TARGETS, ...readTargets(data?.default_role_targets) })}
              initialCustom={readCustomRoles(data?.custom_roles)}
            />
            <CutterSetting userId={user.id} initial={data?.cutter_prefs} />
            <OwnedPrintingSetting userId={user.id} initial={readOwnedPrintings(tagView)} />
          </SettingsGroup>
          <SettingsGroup id="prices" title="Prices">
            <PriceSetting userId={user.id} initial={readPriceSource(tagView)} />
          </SettingsGroup>
          <SettingsGroup id="account" title="Email and account">
            <CheckinSetting userId={user.id} initial={checkin.error ? null : checkin.data?.checkin_emails === true} />
            <AccountSetting hasPassword={hasPassword} />
          </SettingsGroup>
        </div>
      </div>
    </main>
  );
}
