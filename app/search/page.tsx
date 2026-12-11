import Link from "next/link";
import Form from "next/form";
import { admitLocationSearch, LocationAdmissionError } from "@/lib/abuse/location";
import { ProviderLocationSearchFields } from "@/components/providers/provider-location-search-fields";
import { SaveProviderButton } from "@/components/providers/save-provider-button";
import { ListingReviewNotice } from "@/components/providers/listing-review-notice";
import { canJoinAsProvider } from "@/lib/auth/roles";
import { getCurrentProfile } from "@/lib/auth/session";
import { getSavedProviderIds } from "@/lib/saved-providers";
import type { SubdivisionOption } from "@/lib/service-regions";
import { getServerSupabaseClient } from "@/lib/supabase/server";

type SearchPageSearchParams = {
  category?: string | string[];
  language?: string | string[];
  province?: string | string[];
  q?: string | string[];
  region?: string | string[];
  service?: string | string[];
  specialty?: string | string[];
};

type SearchPageProps = {
  searchParams: Promise<SearchPageSearchParams>;
};

type LookupRow = {
  description?: string | null;
  id: string;
  name: string;
  slug: string;
};

type SpecialtyLookupRow = LookupRow & {
  category_id: string | null;
};

type ServiceRegionLookupRow = LookupRow & {
  province_code: string;
};

type ProviderProfileRow = {
  id: string;
  slug: string;
  category_id: string | null;
  business_name: string | null;
  display_name: string | null;
  bio: string | null;
  phone: string | null;
  city: string | null;
  province_state: string | null;
  country: string | null;
  service_area: string | null;
  profile_image_url: string | null;
  accept_new_inquiries: boolean | null;
};

type ProviderRelationRow = {
  provider_profile_id: string;
  language_id?: string;
  service_region_id?: string;
  specialty_id?: string;
};

type ProviderSearchFilters = {
  categoryId: string;
  keyword: string;
  languageId: string;
  provinceCode: string;
  regionId: string;
  specialtyId: string;
};

type ProviderSearchResult = ProviderProfileRow & {
  averageRating: number;
  categoryName: string | null;
  isSaved: boolean;
  languageNames: string[];
  ratingCount: number;
  serviceRegionNames: string[];
  specialtyNames: string[];
};

type ProviderSearchData = {
  categories: LookupRow[];
  errorMessage: string | null;
  filters: ProviderSearchFilters;
  languages: LookupRow[];
  providers: ProviderSearchResult[];
  serviceRegions: ServiceRegionLookupRow[];
  specialties: SpecialtyLookupRow[];
  subdivisions: SubdivisionOption[];
};

const providerSelectColumns = [
  "id",
  "slug",
  "category_id",
  "business_name",
  "display_name",
  "bio",
  "phone",
  "city",
  "province_state",
  "country",
  "service_area",
  "profile_image_url",
  "accept_new_inquiries",
].join(",");
const ratingValues = [1, 2, 3, 4, 5];
const providerSearchFormId = "provider-search-form";
const providerRegionControlId = "provider-region";
const lookupSearchStopWords = new Set([
  "a",
  "about",
  "an",
  "and",
  "any",
  "by",
  "can",
  "for",
  "from",
  "help",
  "hire",
  "i",
  "in",
  "info",
  "information",
  "need",
  "of",
  "on",
  "or",
  "someone",
  "the",
  "to",
  "with",
]);
const broadLookupMatchTokens = new Set([
  "estate",
  "home",
  "property",
  "real",
  "service",
  "services",
  "support",
]);
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type ProviderRatingSummaryRow = {
  provider_profile_id: string;
  average_rating: number | string | null;
  rating_count: number | string;
};

function getSearchParam(value: string | string[] | undefined) {
  const rawValue = Array.isArray(value) ? value[0] : value;

  return rawValue?.trim() ?? "";
}

function normalizeLookupValue(value: string) {
  return value.trim().toLowerCase();
}

function resolveLookupId<TLookup extends LookupRow>(
  value: string,
  lookups: TLookup[],
) {
  const normalizedValue = normalizeLookupValue(value);

  if (!normalizedValue) {
    return "";
  }

  return (
    lookups.find(
      (lookup) =>
        lookup.id === value ||
        normalizeLookupValue(lookup.slug) === normalizedValue ||
        normalizeLookupValue(lookup.name) === normalizedValue,
    )?.id ?? ""
  );
}

function getSelectedCategoryId(
  query: SearchPageSearchParams,
  categories: LookupRow[],
) {
  const categoryId = resolveLookupId(getSearchParam(query.category), categories);

  if (categoryId) {
    return categoryId;
  }

  return resolveLookupId(getSearchParam(query.service), categories);
}

function resolveSubdivisionCode(
  value: string,
  subdivisions: SubdivisionOption[],
) {
  const normalizedValue = normalizeLookupValue(value);

  if (!normalizedValue) {
    return "";
  }

  return (
    subdivisions.find(
      (subdivision) =>
        normalizeLookupValue(subdivision.code) === normalizedValue ||
        normalizeLookupValue(subdivision.name) === normalizedValue,
    )?.code ?? ""
  );
}

function sanitizeSearchTerm(value: string) {
  return value
    .replace(/[%_*,()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function getIlikeExpression(columns: string[], value: string) {
  const sanitizedValue = sanitizeSearchTerm(value);

  if (!sanitizedValue) {
    return "";
  }

  return columns
    .map((column) => `${column}.ilike.%${sanitizedValue}%`)
    .join(",");
}

function getInExpression(column: string, values: string[]) {
  const validValues = values.filter((value) => uuidPattern.test(value));

  if (validValues.length === 0) {
    return "";
  }

  return `${column}.in.(${validValues.join(",")})`;
}

function normalizeSearchText(value: string | null | undefined) {
  return (value ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeSearchToken(token: string) {
  if (token.length > 4 && token.endsWith("ies")) {
    return `${token.slice(0, -3)}y`;
  }

  if (token.length > 3 && token.endsWith("s") && !token.endsWith("ss")) {
    return token.slice(0, -1);
  }

  return token;
}

function getLookupSearchTokens(value: string) {
  return normalizeSearchText(value)
    .split(" ")
    .map(normalizeSearchToken)
    .filter(
      (token) => token.length > 1 && !lookupSearchStopWords.has(token),
    );
}

function doSearchTokensMatch(searchToken: string, lookupToken: string) {
  return (
    searchToken === lookupToken ||
    (searchToken.length >= 4 && lookupToken.startsWith(searchToken)) ||
    (lookupToken.length >= 4 && searchToken.startsWith(lookupToken))
  );
}

function countLookupTokenMatches(searchTokens: string[], lookupTokens: string[]) {
  return searchTokens.filter((searchToken) =>
    lookupTokens.some((lookupToken) =>
      doSearchTokensMatch(searchToken, lookupToken),
    ),
  ).length;
}

function hasSpecificLookupTokenMatch(
  searchTokens: string[],
  lookupTokens: string[],
) {
  return searchTokens.some(
    (searchToken) =>
      searchToken.length >= 5 &&
      !broadLookupMatchTokens.has(searchToken) &&
      lookupTokens.some((lookupToken) =>
        doSearchTokensMatch(searchToken, lookupToken),
      ),
  );
}

function isLookupKeywordMatch(keyword: string, lookup: LookupRow) {
  const normalizedKeyword = normalizeSearchText(keyword);

  if (!normalizedKeyword) {
    return false;
  }

  const searchableText = [
    lookup.name,
    lookup.slug,
    lookup.description ?? "",
  ].join(" ");
  const nameText = normalizeSearchText(`${lookup.name} ${lookup.slug}`);
  const lookupText = normalizeSearchText(searchableText);
  const searchTokens = getLookupSearchTokens(keyword);

  if (searchTokens.length === 0) {
    return false;
  }

  if (
    nameText.includes(normalizedKeyword) ||
    normalizedKeyword.includes(nameText) ||
    lookupText.includes(normalizedKeyword)
  ) {
    return true;
  }

  const nameTokens = getLookupSearchTokens(`${lookup.name} ${lookup.slug}`);
  const textTokens = getLookupSearchTokens(searchableText);
  const nameMatches = countLookupTokenMatches(searchTokens, nameTokens);
  const textMatches = countLookupTokenMatches(
    searchTokens,
    textTokens,
  );
  const hasSpecificNameMatch = hasSpecificLookupTokenMatch(
    searchTokens,
    nameTokens,
  );
  const hasSpecificTextMatch = hasSpecificLookupTokenMatch(
    searchTokens,
    textTokens,
  );

  if (searchTokens.length === 1) {
    const [searchToken] = searchTokens;

    return (
      nameMatches === 1 ||
      (textMatches === 1 && !broadLookupMatchTokens.has(searchToken))
    );
  }

  return (
    nameMatches >= 2 ||
    (hasSpecificNameMatch && searchTokens.length <= 3) ||
    (hasSpecificTextMatch && searchTokens.length <= 3) ||
    textMatches === searchTokens.length ||
    (textMatches >= 2 && textMatches / searchTokens.length >= 0.5)
  );
}

function getKeywordLookupMatches(
  keyword: string,
  categories: LookupRow[],
  specialties: SpecialtyLookupRow[],
) {
  const categoryIds = new Set<string>();
  const specialtyIds = new Set<string>();

  categories.forEach((category) => {
    if (isLookupKeywordMatch(keyword, category)) {
      categoryIds.add(category.id);
    }
  });

  specialties.forEach((specialty) => {
    if (!isLookupKeywordMatch(keyword, specialty)) {
      return;
    }

    specialtyIds.add(specialty.id);

    if (specialty.category_id) {
      categoryIds.add(specialty.category_id);
    }
  });

  return {
    categoryIds: Array.from(categoryIds),
    specialtyIds: Array.from(specialtyIds),
  };
}

function intersectProviderIds(firstIds: string[], secondIds: string[]) {
  const secondIdSet = new Set(secondIds);

  return firstIds.filter((id) => secondIdSet.has(id));
}

function getProviderName(provider: ProviderSearchResult) {
  return (
    provider.business_name ??
    provider.display_name ??
    "Provider profile"
  );
}

function getProviderLocation(provider: ProviderSearchResult) {
  const parts = [provider.city].filter(Boolean);

  return parts.length > 0 ? parts.join(", ") : "Location not added";
}

function getProviderInitials(providerName: string) {
  const initials = providerName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();

  return initials || "MRH";
}

function getRatingSummaryText(averageRating: number, ratingCount: number) {
  if (ratingCount === 0) {
    return "No ratings yet";
  }

  return `${averageRating.toFixed(1)} (${ratingCount} review${
    ratingCount === 1 ? "" : "s"
  })`;
}

function refineCustomerCopy(value: string | null) {
  if (!value) {
    return "Profile details are available soon.";
  }

  return value
    .replace(
      /pre-listing improvement\s+[a-z]+/gi,
      "pre-listing improvements",
    )
    .replace(
      /Repair\s+[a-z]+\s+before listing a property\./gi,
      "Repairs before listing a property.",
    );
}

function StarRating({ rating }: { rating: number }) {
  const roundedRating = Math.round(rating);

  return (
    <span aria-hidden="true" className="inline-flex items-center gap-0.5">
      {ratingValues.map((value) => (
        <span
          key={value}
          className={value <= roundedRating ? "text-amber-400" : "text-stone-300"}
        >
          &#9733;
        </span>
      ))}
    </span>
  );
}

function getPublicProfileImageUrl(value: string | null) {
  if (!value) {
    return null;
  }

  try {
    const url = new URL(value);

    if (url.hostname === "example.com" || url.hostname.endsWith(".example.com")) {
      return null;
    }

    return value;
  } catch {
    return value.startsWith("/") ? value : null;
  }
}

function getNamesById<TLookup extends LookupRow>(
  lookups: TLookup[],
  ids: string[],
) {
  const lookupMap = new Map(lookups.map((lookup) => [lookup.id, lookup.name]));

  return ids
    .map((id) => lookupMap.get(id))
    .filter((name): name is string => Boolean(name));
}

function getCategoryName(categories: LookupRow[], categoryId: string | null) {
  return categories.find((category) => category.id === categoryId)?.name ?? null;
}

function getActiveFilterCount(filters: ProviderSearchFilters) {
  return [
    filters.categoryId,
    filters.languageId,
    filters.regionId || filters.provinceCode,
    filters.specialtyId,
    filters.keyword,
  ].filter(Boolean).length;
}

function getSearchReturnPath(query: SearchPageSearchParams) {
  const params = new URLSearchParams();

  (
    [
      "category",
      "language",
      "province",
      "q",
      "region",
      "service",
      "specialty",
    ] as const
  )
    .map((key) => [key, getSearchParam(query[key])] as const)
    .forEach(([key, value]) => {
      if (value) {
        params.set(key, value);
      }
    });

  const queryString = params.toString();

  return `/search${queryString ? `?${queryString}` : ""}`;
}

async function getProviderIdsForRelation(
  tableName:
    | "provider_languages"
    | "provider_service_regions"
    | "provider_specialties",
  filterColumn: "language_id" | "service_region_id" | "specialty_id",
  filterValue: string,
) {
  const supabase = await getServerSupabaseClient();
  const { data, error } = await supabase
    .from(tableName)
    .select("provider_profile_id")
    .eq(filterColumn, filterValue);

  if (error) {
    return { ids: [] as string[], ok: false };
  }

  return {
    ids: ((data ?? []) as ProviderRelationRow[]).map(
      (row) => row.provider_profile_id,
    ),
    ok: true,
  };
}

async function getProviderIdsForSpecialties(specialtyIds: string[]) {
  if (specialtyIds.length === 0) {
    return { ids: [] as string[], ok: true };
  }

  const supabase = await getServerSupabaseClient();
  const { data, error } = await supabase
    .from("provider_specialties")
    .select("provider_profile_id")
    .in("specialty_id", specialtyIds);

  if (error) {
    return { ids: [] as string[], ok: false };
  }

  return {
    ids: Array.from(
      new Set(
        ((data ?? []) as ProviderRelationRow[]).map(
          (row) => row.provider_profile_id,
        ),
      ),
    ),
    ok: true,
  };
}

async function getProviderIdsForServiceRegions(serviceRegionIds: string[]) {
  if (serviceRegionIds.length === 0) {
    return { ids: [] as string[], ok: true };
  }

  const supabase = await getServerSupabaseClient();
  const { data, error } = await supabase
    .from("provider_service_regions")
    .select("provider_profile_id")
    .in("service_region_id", serviceRegionIds);

  if (error) {
    return { ids: [] as string[], ok: false };
  }

  return {
    ids: Array.from(
      new Set(
        ((data ?? []) as ProviderRelationRow[]).map(
          (row) => row.provider_profile_id,
        ),
      ),
    ),
    ok: true,
  };
}

async function getSearchData(
  query: SearchPageSearchParams,
  currentUserId: string | null,
): Promise<ProviderSearchData> {
  const supabase = await getServerSupabaseClient();
  const [
    categoriesResult,
    languagesResult,
    specialtiesResult,
    serviceRegionsResult,
    subdivisionsResult,
  ] =
    await Promise.all([
      supabase
        .from("categories")
        .select("id,name,slug,description")
        .eq("is_active", true)
        .order("name"),
      supabase
        .from("languages")
        .select("id,name,slug")
        .eq("is_active", true)
        .order("name"),
      supabase
        .from("specialties")
        .select("id,category_id,name,slug,description")
        .eq("is_active", true)
        .order("name"),
      supabase
        .from("service_regions")
        .select("id,name,province_code,slug")
        .eq("is_active", true)
        .order("name"),
      supabase
        .from("canadian_subdivisions")
        .select("code,name,kind")
        .order("display_order"),
    ]);

  const categories = (categoriesResult.data ?? []) as LookupRow[];
  const languages = (languagesResult.data ?? []) as LookupRow[];
  const specialties = (specialtiesResult.data ?? []) as SpecialtyLookupRow[];
  const serviceRegions = (serviceRegionsResult.data ??
    []) as ServiceRegionLookupRow[];
  const subdivisions = (subdivisionsResult.data ??
    []) as SubdivisionOption[];
  const requestedRegionId = resolveLookupId(
    getSearchParam(query.region),
    serviceRegions,
  );
  const requestedRegion = serviceRegions.find(
    (region) => region.id === requestedRegionId,
  );
  const requestedProvinceCode = resolveSubdivisionCode(
    getSearchParam(query.province),
    subdivisions,
  );
  const provinceCode =
    requestedProvinceCode || requestedRegion?.province_code || "";
  const regionId =
    requestedRegion?.province_code === provinceCode ? requestedRegion.id : "";
  const filters: ProviderSearchFilters = {
    categoryId: getSelectedCategoryId(query, categories),
    keyword: getSearchParam(query.q),
    languageId: resolveLookupId(getSearchParam(query.language), languages),
    provinceCode,
    regionId,
    specialtyId: resolveLookupId(getSearchParam(query.specialty), specialties),
  };
  const keywordLookupMatches = getKeywordLookupMatches(
    filters.keyword,
    categories,
    specialties,
  );
  const keywordSpecialtyProviderIds =
    await getProviderIdsForSpecialties(keywordLookupMatches.specialtyIds);
  const keywordLookupError = keywordSpecialtyProviderIds.ok
    ? null
    : "Some keyword matches could not be applied.";
  const lookupError =
    categoriesResult.error ||
    languagesResult.error ||
    specialtiesResult.error ||
    serviceRegionsResult.error ||
    subdivisionsResult.error
      ? "Some filter options could not be loaded."
      : null;
  const filterErrorMessage = lookupError || keywordLookupError;
  const relationFilters: string[][] = [];

  if (filters.languageId) {
    const languageProviderIds = await getProviderIdsForRelation(
      "provider_languages",
      "language_id",
      filters.languageId,
    );

    if (!languageProviderIds.ok) {
      return {
        categories,
        errorMessage: "Language filter could not be applied.",
        filters,
        languages,
        providers: [],
        serviceRegions,
        specialties,
        subdivisions,
      };
    }

    relationFilters.push(languageProviderIds.ids);
  }

  if (filters.specialtyId) {
    const specialtyProviderIds = await getProviderIdsForRelation(
      "provider_specialties",
      "specialty_id",
      filters.specialtyId,
    );

    if (!specialtyProviderIds.ok) {
      return {
        categories,
        errorMessage: "Specialty filter could not be applied.",
        filters,
        languages,
        providers: [],
        serviceRegions,
        specialties,
        subdivisions,
      };
    }

    relationFilters.push(specialtyProviderIds.ids);
  }

  if (filters.regionId) {
    const regionProviderIds = await getProviderIdsForRelation(
      "provider_service_regions",
      "service_region_id",
      filters.regionId,
    );

    if (!regionProviderIds.ok) {
      return {
        categories,
        errorMessage: "Area filter could not be applied.",
        filters,
        languages,
        providers: [],
        serviceRegions,
        specialties,
        subdivisions,
      };
    }

    relationFilters.push(regionProviderIds.ids);
  } else if (filters.provinceCode) {
    const provinceServiceRegionIds = serviceRegions
      .filter((region) => region.province_code === filters.provinceCode)
      .map((region) => region.id);
    const provinceProviderIds = await getProviderIdsForServiceRegions(
      provinceServiceRegionIds,
    );

    if (!provinceProviderIds.ok) {
      return {
        categories,
        errorMessage: "Region filter could not be applied.",
        filters,
        languages,
        providers: [],
        serviceRegions,
        specialties,
        subdivisions,
      };
    }

    relationFilters.push(provinceProviderIds.ids);
  }

  const relationProviderIds =
    relationFilters.length === 0
      ? null
      : relationFilters.reduce((currentIds, nextIds) =>
          intersectProviderIds(currentIds, nextIds),
        );

  if (relationProviderIds?.length === 0) {
    return {
      categories,
      errorMessage: filterErrorMessage,
      filters,
      languages,
      providers: [],
      serviceRegions,
      specialties,
      subdivisions,
    };
  }

  let providerQuery = supabase
    .from("provider_profiles")
    .select(providerSelectColumns)
    .eq("status", "active")
    .order("business_name", { ascending: true, nullsFirst: false });

  if (filters.categoryId) {
    providerQuery = providerQuery.eq("category_id", filters.categoryId);
  }

  if (relationProviderIds) {
    providerQuery = providerQuery.in("id", relationProviderIds);
  }

  const keywordExpression = getIlikeExpression(
    ["business_name", "display_name", "bio", "service_area"],
    filters.keyword,
  );
  const keywordExpressions = [
    keywordExpression,
    getInExpression("category_id", keywordLookupMatches.categoryIds),
    getInExpression("id", keywordSpecialtyProviderIds.ids),
  ].filter(Boolean);

  if (keywordExpressions.length > 0) {
    providerQuery = providerQuery.or(keywordExpressions.join(","));
  }

  const { data: providerRows, error: providerError } = await providerQuery;

  if (providerError) {
    return {
      categories,
      errorMessage: "Provider results could not be loaded.",
      filters,
      languages,
      providers: [],
      serviceRegions,
      specialties,
      subdivisions,
    };
  }

  const providers = (providerRows ?? []) as unknown as ProviderProfileRow[];
  const providerIds = providers.map((provider) => provider.id);

  if (providerIds.length === 0) {
    return {
      categories,
      errorMessage: filterErrorMessage,
      filters,
      languages,
      providers: [],
      serviceRegions,
      specialties,
      subdivisions,
    };
  }

  const [
    providerLanguagesResult,
    providerSpecialtiesResult,
    providerServiceRegionsResult,
    providerRatingSummariesResult,
  ] =
    await Promise.all([
      supabase
        .from("provider_languages")
        .select("provider_profile_id,language_id")
        .in("provider_profile_id", providerIds),
      supabase
        .from("provider_specialties")
        .select("provider_profile_id,specialty_id")
        .in("provider_profile_id", providerIds),
      supabase
        .from("provider_service_regions")
        .select("provider_profile_id,service_region_id")
        .in("provider_profile_id", providerIds)
        .order("created_at"),
      supabase.rpc("get_provider_rating_summaries", {
        target_provider_profile_ids: providerIds,
      }),
    ]);
  const savedProviderIds = currentUserId
    ? await getSavedProviderIds(currentUserId, providerIds)
    : new Set<string>();

  const providerLanguageRows =
    (providerLanguagesResult.data ?? []) as ProviderRelationRow[];
  const providerSpecialtyRows =
    (providerSpecialtiesResult.data ?? []) as ProviderRelationRow[];
  const providerServiceRegionRows =
    (providerServiceRegionsResult.data ?? []) as ProviderRelationRow[];
  const languageIdsByProvider = new Map<string, string[]>();
  const ratingSummariesByProvider = new Map<string, ProviderRatingSummaryRow>();
  const serviceRegionIdsByProvider = new Map<string, string[]>();
  const specialtyIdsByProvider = new Map<string, string[]>();

  providerLanguageRows.forEach((row) => {
    if (!row.language_id) {
      return;
    }

    languageIdsByProvider.set(row.provider_profile_id, [
      ...(languageIdsByProvider.get(row.provider_profile_id) ?? []),
      row.language_id,
    ]);
  });

  providerSpecialtyRows.forEach((row) => {
    if (!row.specialty_id) {
      return;
    }

    specialtyIdsByProvider.set(row.provider_profile_id, [
      ...(specialtyIdsByProvider.get(row.provider_profile_id) ?? []),
      row.specialty_id,
    ]);
  });

  providerServiceRegionRows.forEach((row) => {
    if (!row.service_region_id) {
      return;
    }

    serviceRegionIdsByProvider.set(row.provider_profile_id, [
      ...(serviceRegionIdsByProvider.get(row.provider_profile_id) ?? []),
      row.service_region_id,
    ]);
  });

  ((providerRatingSummariesResult.data ?? []) as ProviderRatingSummaryRow[])
    .forEach((row) => {
      ratingSummariesByProvider.set(row.provider_profile_id, row);
    });

  return {
    categories,
    errorMessage:
      filterErrorMessage ||
      (providerLanguagesResult.error ||
        providerSpecialtiesResult.error ||
        providerServiceRegionsResult.error ||
        providerRatingSummariesResult.error
        ? "Some result details could not be loaded."
        : null),
    filters,
    languages,
    providers: providers.map((provider) => {
      const ratingSummary = ratingSummariesByProvider.get(provider.id);

      return {
        ...provider,
        averageRating: Number(ratingSummary?.average_rating ?? 0),
        categoryName: getCategoryName(categories, provider.category_id),
        isSaved: savedProviderIds.has(provider.id),
        languageNames: getNamesById(
          languages,
          languageIdsByProvider.get(provider.id) ?? [],
        ),
        ratingCount: Number(ratingSummary?.rating_count ?? 0),
        serviceRegionNames: getNamesById(
          serviceRegions,
          serviceRegionIdsByProvider.get(provider.id) ?? [],
        ),
        specialtyNames: getNamesById(
          specialties,
          specialtyIdsByProvider.get(provider.id) ?? [],
        ),
      };
    }),
    serviceRegions,
    specialties,
    subdivisions,
  };
}

function FilterSelect({
  children,
  defaultValue,
  formId,
  id,
  label,
  name,
}: {
  children: React.ReactNode;
  defaultValue: string;
  formId?: string;
  id: string;
  label: string;
  name: string;
}) {
  return (
    <label
      htmlFor={id}
      className="flex min-w-0 flex-col gap-2 text-sm font-medium text-stone-700"
    >
      {label}
      <select
        key={defaultValue}
        id={id}
        form={formId}
        name={name}
        defaultValue={defaultValue}
        className="search-input"
      >
        {children}
      </select>
    </label>
  );
}

function FilterInput({
  defaultValue,
  formId,
  id,
  label,
  name,
  placeholder,
}: {
  defaultValue: string;
  formId?: string;
  id: string;
  label: string;
  name: string;
  placeholder: string;
}) {
  return (
    <label
      htmlFor={id}
      className="flex min-w-0 flex-col gap-2 text-sm font-medium text-stone-700"
    >
      {label}
      <input
        key={defaultValue}
        id={id}
        form={formId}
        name={name}
        type="search"
        defaultValue={defaultValue}
        placeholder={placeholder}
        className="search-input"
      />
    </label>
  );
}

function FilterSummary({
  categories,
  filters,
  languages,
  serviceRegions,
  specialties,
  subdivisions,
}: {
  categories: LookupRow[];
  filters: ProviderSearchFilters;
  languages: LookupRow[];
  serviceRegions: ServiceRegionLookupRow[];
  specialties: SpecialtyLookupRow[];
  subdivisions: SubdivisionOption[];
}) {
  const selectedAreaLabel = filters.regionId
    ? getCategoryName(serviceRegions, filters.regionId)
    : filters.provinceCode
      ? (subdivisions.find(
          (subdivision) => subdivision.code === filters.provinceCode,
        )?.name ?? filters.provinceCode)
      : null;
  const filterLabels = [
    selectedAreaLabel ? `Region: ${selectedAreaLabel}` : null,
    filters.categoryId
      ? `Profession: ${getCategoryName(categories, filters.categoryId)}`
      : null,
    filters.languageId
      ? `Language: ${getCategoryName(languages, filters.languageId)}`
      : null,
    filters.specialtyId
      ? `Specialty: ${getCategoryName(specialties, filters.specialtyId)}`
      : null,
    filters.keyword ? `Keyword: ${filters.keyword}` : null,
  ].filter((label): label is string => Boolean(label));

  if (filterLabels.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-wrap gap-2" aria-label="Applied filters">
      {filterLabels.map((label) => (
        <span
          key={label}
          className="max-w-full break-words rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-medium leading-5 text-emerald-900"
        >
          {label}
        </span>
      ))}
    </div>
  );
}

function getContactLoginHref(returnPath: string) {
  const params = new URLSearchParams({
    next: returnPath,
    reason: "contact-provider",
  });

  return `/login?${params.toString()}`;
}

function ProviderResultCard({
  isSignedIn,
  provider,
  returnPath,
}: {
  isSignedIn: boolean;
  provider: ProviderSearchResult;
  returnPath: string;
}) {
  const providerName = getProviderName(provider);
  const profileImageUrl = getPublicProfileImageUrl(provider.profile_image_url);
  const providerHref = `/providers/${provider.slug || provider.id}`;
  const contactHref = `${providerHref}#contact`;
  const acceptsNewInquiries = provider.accept_new_inquiries ?? true;
  const visibleTags = [
    ...provider.languageNames.slice(0, 2),
    ...provider.specialtyNames.slice(0, 3),
  ].slice(0, 4);
  const hiddenTagCount =
    provider.languageNames.length +
    provider.specialtyNames.length -
    visibleTags.length;

  return (
    <article className="min-w-0 rounded-2xl border border-stone-200 bg-white p-5 transition hover:border-stone-300 sm:p-6">
      <div className="flex flex-col gap-5 xl:flex-row xl:items-start xl:gap-6">
        <div className="flex min-w-0 flex-1 gap-4">
          <div className="size-14 shrink-0 overflow-hidden rounded-xl border border-emerald-100 bg-emerald-50 sm:size-16">
            {profileImageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={profileImageUrl}
                alt={`${providerName} profile`}
                className="size-full object-cover"
              />
            ) : (
              <span className="grid size-full place-items-center text-lg font-semibold text-emerald-800">
                {getProviderInitials(providerName)}
              </span>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-emerald-700">
              {provider.categoryName ?? "Real estate service"}
            </p>

            <h3 className="mt-1.5 break-words text-lg font-semibold leading-snug tracking-tight text-stone-950 sm:text-xl">
              <Link
                href={providerHref}
                className="transition hover:text-teal-800"
              >
                {providerName}
              </Link>
            </h3>
            {provider.display_name &&
            provider.display_name !== provider.business_name ? (
              <p className="mt-1 text-sm text-stone-600">
                {provider.display_name}
              </p>
            ) : null}
            <p className="mt-1.5 text-sm text-stone-500">
              {getProviderLocation(provider)}
            </p>
            <p
              className="mt-3 flex flex-wrap items-center gap-2 text-xs font-medium text-stone-500"
              aria-label={getRatingSummaryText(
                provider.averageRating,
                provider.ratingCount,
              )}
            >
              {provider.ratingCount > 0 ? (
                <StarRating rating={provider.averageRating} />
              ) : null}
              <span>
                {getRatingSummaryText(
                  provider.averageRating,
                  provider.ratingCount,
                )}
              </span>
            </p>
          </div>
        </div>

        <div className="grid gap-2 sm:grid-cols-3 xl:w-44 xl:shrink-0 xl:grid-cols-1">
          <Link href={providerHref} className="search-primary-button">
            View profile
          </Link>
          {acceptsNewInquiries ? (
            <Link
              href={isSignedIn ? contactHref : getContactLoginHref(contactHref)}
              className="search-secondary-button"
            >
              {isSignedIn ? "Contact" : "Log in to contact"}
            </Link>
          ) : (
            <span className="inline-flex min-h-11 items-center justify-center rounded-xl bg-stone-50 px-4 py-2.5 text-sm text-stone-500">
              Contact paused
            </span>
          )}
          <SaveProviderButton
            appearance="search"
            ariaLabel={`${provider.isSaved ? "Unsave" : "Save"} ${providerName}`}
            isSaved={provider.isSaved}
            isSignedIn={isSignedIn}
            providerId={provider.id}
            returnPath={returnPath}
            size="compact"
          />
        </div>
      </div>

      {provider.serviceRegionNames.length > 0 ? (
        <p className="mt-5 rounded-xl bg-emerald-50/70 px-3 py-2 text-xs leading-5 text-emerald-900">
          <span className="font-semibold">Service areas</span>
          <span className="mx-2 text-emerald-300" aria-hidden="true">
            /
          </span>
          {provider.serviceRegionNames.join(" · ")}
        </p>
      ) : null}

      <p className="mt-4 line-clamp-3 break-words text-sm leading-6 text-stone-600">
        {refineCustomerCopy(provider.bio)}
      </p>

      <div className="mt-4 flex flex-wrap gap-1.5 border-t border-stone-100 pt-4">
        {visibleTags.length > 0 ? (
          visibleTags.map((tag) => (
            <span
              key={tag}
              className="rounded-lg bg-stone-50 px-2.5 py-1 text-xs leading-5 text-stone-600"
            >
              {tag}
            </span>
          ))
        ) : (
          <span className="text-xs leading-7 text-stone-500">
            Details available on profile
          </span>
        )}
        {hiddenTagCount > 0 ? (
          <span className="px-1 text-xs leading-7 text-stone-500">
            +{hiddenTagCount} more
          </span>
        ) : null}
      </div>
    </article>
  );
}

function EmptyState({
  hasFilters,
  regionName,
}: {
  hasFilters: boolean;
  regionName: string | null;
}) {
  return (
    <div className="rounded-2xl border border-stone-200 bg-white px-6 py-14 text-center">
      <h3 className="text-xl font-semibold tracking-tight text-stone-950">
        No providers found
      </h3>
      <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-stone-500">
        {hasFilters
          ? regionName
            ? `No active providers currently serve ${regionName}. Try another location or clear a filter.`
            : "No active providers match those filters yet. Try clearing one filter or choosing another area."
          : "No active providers are listed yet. Approved provider profiles will appear here."}
      </p>
      {hasFilters ? (
        <Link href="/search" className="search-primary-button mt-6">
          Clear filters
        </Link>
      ) : null}
    </div>
  );
}

export default async function SearchPage({ searchParams }: SearchPageProps) {
  const query = await searchParams;
  if (getSearchParam(query.province) || getSearchParam(query.region)) {
    try { await admitLocationSearch(); } catch (error) {
      const message = error instanceof LocationAdmissionError ? error.message : "Location search is temporarily unavailable. Please try again later.";
      return <main className="mx-auto max-w-3xl space-y-4 px-6 py-16">
        <h1 className="text-2xl font-semibold">Location search is temporarily paused</h1>
        <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4">{message}</p>
        <div className="flex gap-6"><a href={getSearchReturnPath(query)} className="text-emerald-700 underline">Try this search again</a>
          <Link href="/search" className="text-emerald-700 underline">Browse all providers</Link></div>
      </main>;
    }
  }
  const currentProfile = await getCurrentProfile();
  const searchData = await getSearchData(query, currentProfile?.id ?? null);
  const returnPath = getSearchReturnPath(query);
  const activeFilterCount = getActiveFilterCount(searchData.filters);
  const filteredSpecialties = searchData.filters.categoryId
    ? searchData.specialties.filter(
        (specialty) =>
          specialty.category_id === null ||
          specialty.category_id === searchData.filters.categoryId,
      )
    : searchData.specialties;
  const selectedServiceRegion =
    searchData.serviceRegions.find(
      (region) => region.id === searchData.filters.regionId,
    ) ?? null;

  return (
    <div className="bg-[#f6f7f5]">
      <section className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 px-4 py-7 sm:px-6 sm:py-8 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-700">
              Provider search
            </p>
            <h1 className="mt-2 text-2xl font-semibold leading-tight tracking-tight text-stone-950 sm:text-3xl">
              Find real estate services that cover your area.
            </h1>
            <p className="mt-3 max-w-3xl text-sm leading-6 text-stone-500">
              Filter by service, address, language, and specialty, then compare
              active providers.
            </p>
          </div>
          {canJoinAsProvider(currentProfile?.role) ? (
            <Link
              href="/signup?role=provider"
              className="search-secondary-button shrink-0 self-start lg:self-auto"
            >
              Join as Provider
            </Link>
          ) : null}
        </div>
      </section>

      <section
        className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-8"
        aria-label="Search directory"
      >
        <Form
          id={providerSearchFormId}
          action="/search"
          prefetch={false}
          className="hidden"
          aria-hidden="true"
        />

        <div className="rounded-2xl border border-stone-200 bg-white">
          <ProviderLocationSearchFields
            formId={providerSearchFormId}
            initialProvinceCode={searchData.filters.provinceCode}
            initialRegionId={searchData.filters.regionId}
            initialRegionName={selectedServiceRegion?.name ?? null}
            regionControlId={providerRegionControlId}
          />
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)] lg:items-start">
          <aside
            className="xl:sticky xl:top-28"
            aria-labelledby="search-filters-heading"
          >
            <div className="rounded-2xl border border-stone-200 bg-white p-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-700">
                    Filters
                  </p>
                  <h2
                    id="search-filters-heading"
                    className="mt-2 text-lg font-semibold tracking-tight text-stone-950"
                  >
                    Refine your search
                  </h2>
                </div>
                {activeFilterCount > 0 ? (
                  <span className="shrink-0 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-800">
                    {activeFilterCount} filter
                    {activeFilterCount === 1 ? "" : "s"}
                  </span>
                ) : null}
              </div>

              <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
                <FilterInput
                  id="provider-keyword"
                  formId={providerSearchFormId}
                  name="q"
                  label="Keyword"
                  defaultValue={searchData.filters.keyword}
                  placeholder="Name, service, or keyword"
                />

                <FilterSelect
                  id={providerRegionControlId}
                  formId={providerSearchFormId}
                  name="region"
                  label="Region"
                  defaultValue={searchData.filters.regionId}
                >
                  <option value="">All regions</option>
                  {searchData.serviceRegions.map((region) => (
                    <option key={region.id} value={region.id}>
                      {region.name}
                    </option>
                  ))}
                </FilterSelect>

                <FilterSelect
                  id="provider-category"
                  formId={providerSearchFormId}
                  name="category"
                  label="Profession"
                  defaultValue={searchData.filters.categoryId}
                >
                  <option value="">All professions</option>
                  {searchData.categories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                </FilterSelect>

                <FilterSelect
                  id="provider-specialty"
                  formId={providerSearchFormId}
                  name="specialty"
                  label="Specialty"
                  defaultValue={searchData.filters.specialtyId}
                >
                  <option value="">All specialties</option>
                  {filteredSpecialties.map((specialty) => (
                    <option key={specialty.id} value={specialty.id}>
                      {specialty.name}
                    </option>
                  ))}
                </FilterSelect>

                <FilterSelect
                  id="provider-language"
                  formId={providerSearchFormId}
                  name="language"
                  label="Language"
                  defaultValue={searchData.filters.languageId}
                >
                  <option value="">All languages</option>
                  {searchData.languages.map((language) => (
                    <option key={language.id} value={language.id}>
                      {language.name}
                    </option>
                  ))}
                </FilterSelect>
              </div>
              <div className="mt-5 border-t border-stone-100 pt-5">
                <button
                  type="submit"
                  form={providerSearchFormId}
                  className="search-primary-button w-full"
                >
                  Search providers
                </button>
                {activeFilterCount > 0 ? (
                  <Link
                    href="/search"
                    className="mt-3 flex min-h-10 items-center justify-center rounded-lg text-sm font-medium text-stone-500 transition hover:text-stone-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
                  >
                    Clear filters
                  </Link>
                ) : null}
              </div>
            </div>
          </aside>

          <section className="min-w-0" aria-labelledby="search-results-heading">
            <div className="mb-5"><ListingReviewNotice /></div>
            {searchData.errorMessage ? (
              <p
                className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900"
                role="status"
              >
                {searchData.errorMessage}
              </p>
            ) : null}

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-700">
                  Results
                </p>
                <h2
                  id="search-results-heading"
                  className="mt-2 text-xl font-semibold tracking-tight text-stone-950 sm:text-2xl"
                >
                  {searchData.providers.length} provider
                  {searchData.providers.length === 1 ? "" : "s"} available
                </h2>
              </div>
              {activeFilterCount > 0 ? (
                <Link
                  href="/search"
                  className="inline-flex min-h-10 items-center rounded-lg text-sm font-medium text-stone-500 transition hover:text-stone-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
                >
                  Clear filters
                </Link>
              ) : null}
            </div>

            {activeFilterCount > 0 ? (
              <div className="mt-4">
                <FilterSummary
                  categories={searchData.categories}
                  filters={searchData.filters}
                  languages={searchData.languages}
                  serviceRegions={searchData.serviceRegions}
                  specialties={searchData.specialties}
                  subdivisions={searchData.subdivisions}
                />
              </div>
            ) : null}

            <div className="mt-5 grid gap-4">
              {searchData.providers.length > 0 ? (
                searchData.providers.map((provider) => (
                  <ProviderResultCard
                    key={provider.id}
                    isSignedIn={Boolean(currentProfile)}
                    provider={provider}
                    returnPath={returnPath}
                  />
                ))
              ) : (
                <EmptyState
                  hasFilters={activeFilterCount > 0}
                  regionName={selectedServiceRegion?.name ?? null}
                />
              )}
            </div>
          </section>
        </div>
      </section>
    </div>
  );
}
