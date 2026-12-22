export interface NavModule {
    id: string;
    label: string;
    description: string;
    desktopOnly?: boolean;
    alwaysVisibleToManagers?: boolean;
}

export const ALL_MODULES: NavModule[] = [
    {
        id: 'dashboard',
        label: 'Dashboard',
        description: 'Group overview, notes, meetings and metrics',
    },
    {
        id: 'logbook',
        label: 'Logbook',
        description: 'Lab notebook and quick notes',
    },
    {
        id: 'drive-reports',
        label: 'Drive Reports',
        description: 'Weekly reports synced with Google Drive',
    },
    {
        id: 'samples',
        label: 'Samples',
        description: 'Lab samples and their lineage',
    },
    {
        id: 'tasks',
        label: 'Tasks',
        description: 'Kanban board for tasks and goals',
    },
    {
        id: 'calendar',
        label: 'Calendar',
        description: 'Events, meetings and due dates',
    },
    {
        id: 'google-drive',
        label: 'Google Drive',
        description: 'Shared Google Drive files',
    },
    {
        id: 'knowledge',
        label: 'Knowledge Base',
        description: 'Documentation and protocols',
    },
    {
        id: 'settings',
        label: 'Settings',
        description: 'Group, members and integrations',
        alwaysVisibleToManagers: true,
    },
    {
        id: 'map-analyzer',
        label: 'Map Analyzer',
        description: 'Spectral map analysis and processing',
        desktopOnly: true,
    },
];

/** Roles that manage settings and members. Keep in step with private.managed_group_ids() in the database. */
export function isManagerRole(role: string | null | undefined): boolean {
    return role === 'supervisor' || role === 'labmanager' || role === 'owner';
}

export function roleLabel(role: string): string {
    return ROLE_LABELS[role as ConfigurableGroupRole]?.name ?? (role === 'owner' ? 'Owner' : role);
}

export const GROUP_ROLES = ['student', 'researcher', 'supervisor', 'labmanager'] as const;
export type ConfigurableGroupRole = typeof GROUP_ROLES[number];

export const ROLE_LABELS: Record<ConfigurableGroupRole, { name: string; description: string; badgeClass: string }> = {
    student: {
        name: 'Student',
        description: 'Members in training or writing a thesis',
        badgeClass: 'bg-emerald-100 text-emerald-700 border-emerald-200',
    },
    researcher: {
        name: 'Researcher',
        description: 'Lab researchers and scientists',
        badgeClass: 'bg-blue-100 text-blue-700 border-blue-200',
    },
    supervisor: {
        name: 'Supervisor',
        description: 'Project leads and coordinators',
        badgeClass: 'bg-violet-100 text-violet-700 border-violet-200',
    },
    labmanager: {
        name: 'Lab Manager',
        description: 'Technical and lab managers',
        badgeClass: 'bg-amber-100 text-amber-700 border-amber-200',
    },
};

/** Modules shown to each role until a group saves its own configuration. */
export const DEFAULT_ROLE_PERMISSIONS: Record<ConfigurableGroupRole, string[]> = {
    student: [
        'dashboard',
        'logbook',
        'drive-reports',
        'samples',
        'tasks',
        'calendar',
        'knowledge',
        'map-analyzer',
    ],
    researcher: [
        'dashboard',
        'logbook',
        'drive-reports',
        'samples',
        'tasks',
        'calendar',
        'google-drive',
        'knowledge',
        'map-analyzer',
    ],
    supervisor: [
        'dashboard',
        'logbook',
        'drive-reports',
        'samples',
        'tasks',
        'calendar',
        'google-drive',
        'knowledge',
        'settings',
        'map-analyzer',
    ],
    labmanager: [
        'dashboard',
        'logbook',
        'drive-reports',
        'samples',
        'tasks',
        'calendar',
        'google-drive',
        'knowledge',
        'settings',
        'map-analyzer',
    ],
};

/** Modules that cannot be switched off for a role. */
export function isModuleLocked(role: ConfigurableGroupRole, moduleId: string): boolean {
    return moduleId === 'map-analyzer' || (moduleId === 'settings' && isManagerRole(role));
}

/** Flattens the matrix for the database: ['student:dashboard', 'student:logbook', ...] */
export function serializePermissions(matrix: Record<ConfigurableGroupRole, string[]>): string[] {
    return GROUP_ROLES.flatMap(role => (matrix[role] || []).map(moduleId => `${role}:${moduleId}`));
}

/** Accepts only entries that name a known role and module. */
export function isValidPermissionList(value: unknown): value is string[] {
    return Array.isArray(value) && value.length > 0 && value.every(entry => {
        const [role, moduleId, extra] = String(entry).split(':');
        return extra === undefined && (GROUP_ROLES as readonly string[]).includes(role) && ALL_MODULES.some(module => module.id === moduleId);
    });
}

/** Reads groups.visible_modules. A missing or empty list means the default matrix. */
export function parsePermissions(visibleModules?: string[] | null): Record<ConfigurableGroupRole, string[]> {
    const saved = Array.isArray(visibleModules) ? visibleModules : [];
    const perRole = saved.some(entry => entry.includes(':'));
    const matrix = {} as Record<ConfigurableGroupRole, string[]>;
    for (const role of GROUP_ROLES) {
        const enabled = perRole
            ? saved.filter(entry => entry.startsWith(`${role}:`)).map(entry => entry.slice(role.length + 1))
            // Older groups saved one list for every role; it narrows the defaults.
            : DEFAULT_ROLE_PERMISSIONS[role].filter(moduleId => !saved.length || saved.includes(moduleId));
        const locked = ALL_MODULES.map(module => module.id).filter(moduleId => isModuleLocked(role, moduleId));
        matrix[role] = [...new Set([...enabled, ...locked])];
    }
    return matrix;
}

/** Whether a user sees a module. */
export function isModuleAllowed({
    moduleId,
    role,
    isOwner = false,
    isSysAdmin = false,
    isDesktopClient = false,
    visibleModules,
}: {
    moduleId: string;
    role: string | null | undefined;
    isOwner?: boolean;
    isSysAdmin?: boolean;
    isDesktopClient?: boolean;
    visibleModules?: string[] | null;
}): boolean {
    // Needs the local engine, so it is never shown on the web and is open to every role on desktop.
    if (moduleId === 'map-analyzer') return isDesktopClient;
    // The owner is not a configurable role and must not fall back to the student modules.
    if (isSysAdmin || isOwner || role === 'owner') return true;

    const matrix = parsePermissions(visibleModules);
    return (matrix[role as ConfigurableGroupRole] ?? matrix.student).includes(moduleId);
}
