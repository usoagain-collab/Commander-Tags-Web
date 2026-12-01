// Packages (V3, migration 0057): the hook that loads and saves your packages. Until the migration runs, loading
// fails quietly. The package logic lives in src/core/deck/packages.ts.
import { useCallback, useEffect, useState } from "react";
import { browserApi } from "@/api/browser";
import { type PackageCard, type CardPackage, cleanPackageName } from "@/core/deck/packages";

export type Packages = {
  /** null while loading; false when packages aren't switched on yet (migration 0057) or you're signed out. */
  available: boolean | null;
  list: CardPackage[];
  create: (name: string, cards: PackageCard[]) => Promise<string | null>;
  rename: (id: string, name: string) => Promise<string | null>;
  remove: (id: string) => Promise<string | null>;
};

export function usePackages(userId: string | null): Packages {
  const api = browserApi();
  const [available, setAvailable] = useState<boolean | null>(userId ? null : false);
  const [list, setList] = useState<CardPackage[]>([]);

  const load = useCallback(async () => {
    const { data, error } = await api.packages.list();
    if (error) return setAvailable(false);
    type Row = { id: string; name: string; card_package_cards: PackageCard[] };
    setList(((data ?? []) as Row[]).map((p) => ({ id: p.id, name: p.name, cards: p.card_package_cards ?? [] })));
    setAvailable(true);
  }, [api]);

  useEffect(() => {
    if (userId) load();
  }, [userId, load]);

  const taken = (m: string, name: string) => (/duplicate|unique/i.test(m) ? `You already have a package called ${name}.` : m);

  const create = useCallback(
    async (raw: string, cards: PackageCard[]) => {
      const name = cleanPackageName(raw);
      if (!name) return "A package needs a name.";
      if (!cards.length) return "There are no cards to save.";
      const { error, cardsFailed } = await api.packages.create(name, cards);
      if (error) return cardsFailed ? error.message : taken(error.message, name);
      await load();
      return null;
    },
    [api, load],
  );

  const rename = useCallback(
    async (id: string, raw: string) => {
      const name = cleanPackageName(raw);
      if (!name) return "A package needs a name.";
      const { error } = await api.packages.rename(id, name);
      if (error) return taken(error.message, name);
      await load();
      return null;
    },
    [api, load],
  );

  const remove = useCallback(
    async (id: string) => {
      const { error } = await api.packages.remove(id);
      if (error) return error.message;
      setList((l) => l.filter((p) => p.id !== id));
      return null;
    },
    [api],
  );

  return { available, list, create, rename, remove };
}
