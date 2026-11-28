import { Form, Head, Link, router } from '@inertiajs/react';
import { ArrowRight, FileText, UserRound } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import InputError from '@/components/input-error';
import { Button } from '@/components/ui/button';
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { edit, index, store, update } from '@/routes/leads';

const NO_DATA_SOURCE = '__none__';
const DRAFT_STORAGE_KEY = 'leadgen:add-lead-draft';

function readDraft(): Record<string, string> {
    try {
        const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);

        return raw ? JSON.parse(raw) : {};
    } catch {
        return {};
    }
}

function writeDraft(values: Record<string, string>) {
    try {
        window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(values));
    } catch {
        // Ignore storage failures (private browsing, quota, etc).
    }
}

function clearDraft() {
    try {
        window.localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
        // Ignore storage failures.
    }
}

type CompanyContactCount = { company: string; agentId: string; count: number };

function CompanyField({
    defaultValue,
    agentId,
    result,
}: {
    defaultValue: string;
    agentId: string;
    result: CompanyContactCount;
}) {
    const [company, setCompany] = useState(defaultValue);
    const ownerId = agentId || result.agentId;
    const matches = result.company === company && result.agentId === ownerId;
    useEffect(() => {
        if (matches) {
            return;
        }

        let cancel: (() => void) | undefined;
        const timer = setTimeout(() => {
            router.reload({
                only: ['companyContactCount'],
                data: { company_name: company, agent_id: ownerId },
                onCancelToken: (token) => {
                    cancel = () => token.cancel();
                },
            });
        }, 250);

        return () => {
            clearTimeout(timer);
            cancel?.();
        };
    }, [company, ownerId, matches]);
    const count = matches ? result.count : undefined;

    return (
        <>
            <div className="flex items-center gap-2">
                <Label htmlFor="company_name">Company *</Label>
                <span className="text-xs text-muted-foreground" role="status">
                    (
                    {count === undefined
                        ? 'Loading contacts…'
                        : `${count} ${count === 1 ? 'contact' : 'contacts'}`}
                    )
                </span>
            </div>
            <Input
                id="company_name"
                name="company_name"
                required
                defaultValue={defaultValue}
                onChange={(event) => setCompany(event.target.value)}
                className="mt-2"
            />
        </>
    );
}

/** Placeholder values imports store for a blank field (Lead::isPlaceholder()). */
const isPlaceholder = (value: string) =>
    ['', 'n/a', 'na', 'none', 'null', '-'].includes(value.trim().toLowerCase());

/** Mirrors Lead::sourceFromLink() so the form fills the source as you type. */
const LINK_SOURCES = { tendata: 'Tendata', lusha: 'Lusha' } as const;
const sourceFromLink = (url: string): string | undefined =>
    Object.entries(LINK_SOURCES).find(([domain]) =>
        new RegExp(`(^|[/.@])${domain}\\.[a-z]{2,}`, 'i').test(url.trim()),
    )?.[1];

/** Mirrors StoreLeadRequest::shortenLinkedInUrl(). */
const LINKEDIN_PAGE_TYPES = ['in', 'company', 'school', 'showcase'];
const shortenLinkedInUrl = (value: string): string => {
    const url = value.trim();
    let parsed: URL;

    try {
        parsed = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`);
    } catch {
        return url;
    }

    if (!/(^|\.)linkedin\.com$/.test(parsed.hostname)) {
        return url;
    }

    let segments = parsed.pathname.split('/').filter(Boolean);

    if (
        LINKEDIN_PAGE_TYPES.includes(segments[0]?.toLowerCase()) &&
        segments[1]
    ) {
        segments = [segments[0].toLowerCase(), segments[1]];
    }

    return `https://linkedin.com/${segments.join('/')}`.replace(/\/$/, '');
};

function DataSourceSelect({
    id,
    name,
    defaultValue,
    suggested,
    onValueChange,
}: {
    id: string;
    name: string;
    defaultValue: string;
    /** Source implied by the Link field, applied only while none is chosen. */
    suggested?: string;
    onValueChange?: (value: string) => void;
}) {
    // An explicit pick wins; otherwise the saved value, then the suggestion.
    // A saved placeholder such as "N/A" counts as no source, and a saved
    // spelling such as "TENDATA/LUSHA" selects its matching option.
    const [chosen, setChosen] = useState<string | null>(null);
    const saved = isPlaceholder(defaultValue)
        ? ''
        : (dataSources.find(
              (source) =>
                  source.toLowerCase() ===
                  defaultValue.replace(/\s+/g, '').toLowerCase(),
          ) ?? defaultValue);
    const value = chosen ?? (saved || suggested || NO_DATA_SOURCE);

    const handleValueChange = (next: string) => {
        setChosen(next);
        onValueChange?.(next === NO_DATA_SOURCE ? '' : next);
    };

    return (
        <>
            <input
                type="hidden"
                name={name}
                value={value === NO_DATA_SOURCE ? '' : value}
            />
            <Select value={value} onValueChange={handleValueChange}>
                <SelectTrigger id={id} className="mt-2 w-full">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value={NO_DATA_SOURCE}>
                        Select a source
                    </SelectItem>
                    {dataSources.map((source) => (
                        <SelectItem key={source} value={source}>
                            {source}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </>
    );
}
type CountryOption = { code: string; name: string };
const NO_COUNTRY = '__none__';

/**
 * Country picker that submits the ISO code (country_code). A saved code
 * missing from the list stays selectable so editing a lead never drops it.
 */
function CountrySelect({
    id,
    name,
    defaultValue,
    countries,
    onValueChange,
}: {
    id: string;
    name: string;
    defaultValue: string;
    countries: CountryOption[];
    onValueChange?: (value: string) => void;
}) {
    const saved = isPlaceholder(defaultValue)
        ? ''
        : defaultValue.trim().toUpperCase();
    const [value, setValue] = useState(saved || NO_COUNTRY);
    const options =
        saved && !countries.some((country) => country.code === saved)
            ? [{ code: saved, name: saved }, ...countries]
            : countries;

    const handleValueChange = (next: string) => {
        setValue(next);
        onValueChange?.(next === NO_COUNTRY ? '' : next);
    };

    return (
        <>
            <input
                type="hidden"
                name={name}
                value={value === NO_COUNTRY ? '' : value}
            />
            <Select value={value} onValueChange={handleValueChange}>
                <SelectTrigger id={id} className="mt-2 w-full">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                    <SelectItem value={NO_COUNTRY}>Select a country</SelectItem>
                    {options.map((country) => (
                        <SelectItem key={country.code} value={country.code}>
                            {country.name === country.code
                                ? country.code
                                : `${country.name} (${country.code})`}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </>
    );
}

type Lead = Record<string, string | number | null> & {
    id: number;
    company_name: string;
};
const fields = [
    { name: 'lead_date', label: 'Date', type: 'date' },
    { name: 'company_name', label: 'Company', required: true },
    { name: 'website', label: 'Website' },
    { name: 'contact_person', label: 'First Name', requiredOnCreate: true },
    {
        name: 'email',
        label: 'Email',
        type: 'email',
        requiredOnCreate: true,
    },
    { name: 'secondary_email', label: 'Secondary Email', type: 'email' },
    { name: 'country_code', label: 'Country' },
    { name: 'city', label: 'City' },
    { name: 'import_trades', label: 'Import Trades' },
    { name: 'linkedin_url', label: 'LinkedIn', type: 'url' },
    { name: 'data_source', label: 'Sources of Data' },
    { name: 'source_url', label: 'Link', type: 'url' },
];
const dataSources = ['Tendata', 'Lusha', 'Tendata/Lusha', 'Email', 'Manual'];
const fieldLabel = (name: string) =>
    fields.find((field) => field.name === name)?.label ??
    name
        .replaceAll('_', ' ')
        .replace(/\b\w/g, (letter) => letter.toUpperCase());
const historyValue = (value: string | number | null) =>
    value === null || value === '' ? '(empty)' : String(value);
type ChangeHistoryEntry = {
    id: number;
    description: string;
    created_at: string;
    user: { id: number; name: string } | null;
    metadata: {
        changes?: Record<
            string,
            { old: string | number | null; new: string | number | null }
        >;
    } | null;
};
const titleCaseName = (value: string) =>
    value
        .trim()
        .toLocaleLowerCase()
        .replace(/(^|[\s'-])\p{L}/gu, (letter) => letter.toLocaleUpperCase());

export default function LeadForm({
    lead,
    defaults,
    formVersion,
    agents,
    companyContactCount,
    changeHistory = [],
    nextLeadId = null,
    canUpdate = true,
    countries,
}: {
    countries: CountryOption[];
    lead: Lead | null;
    defaults: Record<string, string | number | null>;
    formVersion: number;
    companyContactCount: CompanyContactCount;
    agents: Array<{ id: number; name: string }>;
    changeHistory?: ChangeHistoryEntry[];
    nextLeadId?: number | null;
    canUpdate?: boolean;
}) {
    const form = lead ? update.form(lead.id) : store.form();
    const isCreating = !lead;
    const [draft] = useState<Record<string, string>>(() =>
        isCreating ? readDraft() : {},
    );
    const defaultFor = (name: string) =>
        String(lead?.[name] ?? draft[name] ?? defaults[name] ?? '');
    const [selectedAgent, setSelectedAgent] = useState(
        String(
            lead?.agent_id ??
                draft.agent_id ??
                defaults.agent_id ??
                agents[0]?.id ??
                '',
        ),
    );
    // Mirrors Lead::fillDerivedFields(): a Tendata/Lusha link names the
    // source, and a lead without a link (blank or "N/A") is Manual.
    const suggestSource = (link: string) =>
        sourceFromLink(link) ?? (isPlaceholder(link) ? 'Manual' : undefined);
    const [suggestedSource, setSuggestedSource] = useState<string | undefined>(
        () => suggestSource(defaultFor('source_url')),
    );
    const autosaveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
        undefined,
    );

    const scheduleAutosave = (formEl: HTMLFormElement | null) => {
        if (!isCreating || !formEl) {
            return;
        }

        if (autosaveTimer.current) {
            clearTimeout(autosaveTimer.current);
        }

        autosaveTimer.current = setTimeout(() => {
            writeDraft(
                Object.fromEntries(new FormData(formEl)) as Record<
                    string,
                    string
                >,
            );
        }, 400);
    };

    const updateDraftField = (name: string, value: string) => {
        if (!isCreating) {
            return;
        }

        writeDraft({ ...readDraft(), [name]: value });
    };

    useEffect(() => {
        return () => {
            if (autosaveTimer.current) {
                clearTimeout(autosaveTimer.current);
            }
        };
    }, []);

    return (
        <>
            <Head
                title={
                    lead
                        ? `${canUpdate ? 'Edit' : 'View'} ${lead.company_name}`
                        : 'Add Lead'
                }
            />
            <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 p-4 md:p-6">
                <Form
                    key={formVersion}
                    {...form}
                    resetOnSuccess={!lead}
                    onInput={(event) =>
                        scheduleAutosave(
                            (event.target as HTMLElement).closest('form'),
                        )
                    }
                    onSuccess={() => {
                        if (isCreating) {
                            clearDraft();
                        }
                    }}
                    onError={(errors) => {
                        const companyError = errors.company_name;

                        if (
                            typeof companyError === 'string' &&
                            companyError.includes('maximum of 10')
                        ) {
                            toast.error(companyError);
                        }

                        const emailError = errors.email;

                        if (
                            typeof emailError === 'string' &&
                            emailError.includes('already saved')
                        ) {
                            toast.error(emailError);
                        }
                    }}
                    className="flex flex-col gap-6"
                >
                    {({ errors, processing }) => (
                        <>
                            {agents.length > 0 && (
                                <Card>
                                    <CardHeader>
                                        <div className="flex items-center gap-3">
                                            <div className="rounded-lg bg-primary/10 p-2 text-primary">
                                                <UserRound className="size-5" />
                                            </div>
                                            <div>
                                                <CardTitle>
                                                    Lead owner
                                                </CardTitle>
                                                <CardDescription>
                                                    Choose which agent this lead
                                                    belongs to.
                                                </CardDescription>
                                            </div>
                                        </div>
                                    </CardHeader>
                                    <CardContent>
                                        <Label htmlFor="agent_id">Agent</Label>
                                        <Select
                                            name="agent_id"
                                            onValueChange={(value) => {
                                                setSelectedAgent(value);
                                                updateDraftField(
                                                    'agent_id',
                                                    value,
                                                );
                                            }}
                                            defaultValue={selectedAgent}
                                        >
                                            <SelectTrigger
                                                id="agent_id"
                                                className="mt-2 w-full"
                                            >
                                                <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                                {agents.map((agent) => (
                                                    <SelectItem
                                                        key={agent.id}
                                                        value={String(agent.id)}
                                                    >
                                                        {agent.name}
                                                    </SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                    </CardContent>
                                </Card>
                            )}
                            <Card>
                                <CardHeader>
                                    <div className="flex items-center gap-3">
                                        <div className="rounded-lg bg-primary/10 p-2 text-primary">
                                            <FileText className="size-5" />
                                        </div>
                                        <div>
                                            <CardTitle>
                                                Raw lead details
                                            </CardTitle>
                                            <CardDescription>
                                                {canUpdate
                                                    ? 'Match the fields from the raw lead source.'
                                                    : 'This lead belongs to another agent, so it is read-only.'}
                                            </CardDescription>
                                        </div>
                                    </div>
                                </CardHeader>
                                <CardContent>
                                    <fieldset
                                        disabled={!canUpdate}
                                        className="grid gap-4 md:grid-cols-2"
                                    >
                                        {fields.map((field) => {
                                            const value = defaultFor(
                                                field.name,
                                            );
                                            const isRequired =
                                                field.required ||
                                                (field.requiredOnCreate &&
                                                    isCreating);

                                            return (
                                                <div key={field.name}>
                                                    {field.name !==
                                                        'company_name' && (
                                                        <Label
                                                            htmlFor={field.name}
                                                        >
                                                            {field.label}
                                                            {isRequired
                                                                ? ' *'
                                                                : ''}
                                                        </Label>
                                                    )}
                                                    {field.name ===
                                                    'company_name' ? (
                                                        <CompanyField
                                                            result={
                                                                companyContactCount
                                                            }
                                                            defaultValue={value}
                                                            agentId={
                                                                selectedAgent
                                                            }
                                                        />
                                                    ) : field.name ===
                                                      'country_code' ? (
                                                        <CountrySelect
                                                            id={field.name}
                                                            name={field.name}
                                                            defaultValue={value}
                                                            countries={
                                                                countries
                                                            }
                                                            onValueChange={(
                                                                next,
                                                            ) =>
                                                                updateDraftField(
                                                                    field.name,
                                                                    next,
                                                                )
                                                            }
                                                        />
                                                    ) : field.name ===
                                                      'data_source' ? (
                                                        <DataSourceSelect
                                                            id={field.name}
                                                            name={field.name}
                                                            defaultValue={value}
                                                            suggested={
                                                                suggestedSource
                                                            }
                                                            onValueChange={(
                                                                next,
                                                            ) =>
                                                                updateDraftField(
                                                                    field.name,
                                                                    next,
                                                                )
                                                            }
                                                        />
                                                    ) : (
                                                        <Input
                                                            id={field.name}
                                                            name={field.name}
                                                            type={
                                                                field.type ===
                                                                'email'
                                                                    ? 'text'
                                                                    : (field.type ??
                                                                      'text')
                                                            }
                                                            inputMode={
                                                                field.type ===
                                                                'email'
                                                                    ? 'email'
                                                                    : undefined
                                                            }
                                                            defaultValue={
                                                                field.type ===
                                                                'date'
                                                                    ? value.slice(
                                                                          0,
                                                                          10,
                                                                      )
                                                                    : value
                                                            }
                                                            required={
                                                                isRequired
                                                            }
                                                            onBlur={
                                                                field.name ===
                                                                'contact_person'
                                                                    ? (
                                                                          event,
                                                                      ) => {
                                                                          event.currentTarget.value =
                                                                              titleCaseName(
                                                                                  event
                                                                                      .currentTarget
                                                                                      .value,
                                                                              );
                                                                      }
                                                                    : field.type ===
                                                                        'email'
                                                                      ? (
                                                                            event,
                                                                        ) => {
                                                                            event.currentTarget.value =
                                                                                event.currentTarget.value
                                                                                    .trim()
                                                                                    .toLowerCase();
                                                                        }
                                                                      : field.name ===
                                                                          'linkedin_url'
                                                                        ? (
                                                                              event,
                                                                          ) => {
                                                                              event.currentTarget.value =
                                                                                  shortenLinkedInUrl(
                                                                                      event
                                                                                          .currentTarget
                                                                                          .value,
                                                                                  );
                                                                          }
                                                                        : undefined
                                                            }
                                                            onChange={
                                                                field.name ===
                                                                'source_url'
                                                                    ? (event) =>
                                                                          setSuggestedSource(
                                                                              suggestSource(
                                                                                  event
                                                                                      .target
                                                                                      .value,
                                                                              ),
                                                                          )
                                                                    : undefined
                                                            }
                                                            className={
                                                                field.type ===
                                                                'email'
                                                                    ? 'mt-2 lowercase'
                                                                    : 'mt-2'
                                                            }
                                                        />
                                                    )}
                                                    <InputError
                                                        className="mt-1"
                                                        message={
                                                            errors[field.name]
                                                        }
                                                    />
                                                </div>
                                            );
                                        })}
                                    </fieldset>
                                </CardContent>
                            </Card>
                            <div className="flex items-center justify-between gap-3">
                                {!isCreating && nextLeadId ? (
                                    <Button asChild variant="outline">
                                        <Link href={edit(nextLeadId)}>
                                            Next lead
                                            <ArrowRight />
                                        </Link>
                                    </Button>
                                ) : (
                                    <div />
                                )}
                                <div className="flex gap-3">
                                    <Button
                                        type="button"
                                        variant="outline"
                                        onClick={() => history.back()}
                                    >
                                        {canUpdate ? 'Cancel' : 'Back'}
                                    </Button>
                                    {canUpdate && (
                                        <Button
                                            type="submit"
                                            disabled={processing}
                                        >
                                            {processing
                                                ? 'Saving…'
                                                : 'Save lead'}
                                        </Button>
                                    )}
                                </div>
                            </div>
                        </>
                    )}
                </Form>
                {!isCreating && changeHistory.length > 0 && (
                    <Card>
                        <CardHeader>
                            <CardTitle>Change history</CardTitle>
                            <CardDescription>
                                Field edits recorded for this lead, most recent
                                first.
                            </CardDescription>
                        </CardHeader>
                        <CardContent className="divide-y">
                            {changeHistory.map((entry) => {
                                const changes = Object.entries(
                                    entry.metadata?.changes ?? {},
                                );

                                return (
                                    <div key={entry.id} className="py-3">
                                        <p className="text-sm font-medium">
                                            {entry.description}
                                        </p>
                                        <p className="text-xs text-muted-foreground">
                                            {entry.user?.name ?? 'Deleted user'}{' '}
                                            ·{' '}
                                            {new Date(
                                                entry.created_at,
                                            ).toLocaleString()}
                                        </p>
                                        {changes.length > 0 && (
                                            <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                                                {changes.map(
                                                    ([field, change]) => (
                                                        <li key={field}>
                                                            <span className="font-medium text-foreground">
                                                                {fieldLabel(
                                                                    field,
                                                                )}
                                                                :
                                                            </span>{' '}
                                                            {historyValue(
                                                                change.old,
                                                            )}{' '}
                                                            →{' '}
                                                            {historyValue(
                                                                change.new,
                                                            )}
                                                        </li>
                                                    ),
                                                )}
                                            </ul>
                                        )}
                                    </div>
                                );
                            })}
                        </CardContent>
                    </Card>
                )}
            </div>
        </>
    );
}
LeadForm.layout = { breadcrumbs: [{ title: 'Leads', href: index() }] };
