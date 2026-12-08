'use client';

import { useState, useEffect, useMemo } from 'react';
import { useSession } from 'next-auth/react';
import { Download, Shield, Bell, BellOff, Settings, Edit2 } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { Checkbox } from '../ui/checkbox';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select';
import { Switch } from '../ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../ui/table';
import { Badge } from '../ui/badge';
import { Combobox } from '../ui/combobox';
import { exportRowsToXlsx } from '@/lib/export-xlsx';
import { ColumnName, T, lt } from '@/lib/i18n/client';

type User = {
  id: string;
  name: string | null;
  email: string | null;
  role: string;
  isAuthorized: boolean;
  authorizedAt: Date | null;
  authorizedBy: string | null;
  emailVerified: Date | null;
  paymentNotifications: boolean;
  counteragentUuid: string | null;
};

type CounterAgent = {
  counteragent_uuid: string;
  name: string | null;
  counteragent: string | null;
};

type ModuleFeature = {
  uuid: string;
  name: string;
  key: string;
  isActive: boolean;
};

type Module = {
  uuid: string;
  name: string;
  key: string;
  isActive: boolean;
  ModuleFeature: ModuleFeature[];
};

type UserPermission = {
  uuid: string;
  moduleFeature: {
    uuid: string;
    name: string;
    key: string;
    moduleUuid: string;
  };
};

type UserColKey = 'email' | 'name' | 'counteragent' | 'role' | 'isAuthorized' | 'paymentNotifications' | 'authorizedBy' | 'authorizedAt';

type UserColumnConfig = {
  key: UserColKey;
  label: string;
  width: number;
  visible: boolean;
};

const USER_STORAGE_KEY = 'users-management-table-columns';
const USER_STORAGE_VERSION = '1';

const defaultUserColumns: UserColumnConfig[] = [
  { key: 'email', label: 'Email', width: 200, visible: true },
  { key: 'name', label: 'Name', width: 140, visible: true },
  { key: 'counteragent', label: 'Counteragent', width: 200, visible: true },
  { key: 'role', label: 'Role', width: 160, visible: true },
  { key: 'isAuthorized', label: 'Authorized', width: 160, visible: true },
  { key: 'authorizedBy', label: 'Authorized By', width: 150, visible: true },
  { key: 'authorizedAt', label: 'Authorized At', width: 140, visible: true },
];

export default function UsersManagementTable() {
  const { data: session } = useSession();
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [newUser, setNewUser] = useState({ email: '', name: '', role: 'user' });
  const [addingUser, setAddingUser] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [updatingPaymentNotificationIds, setUpdatingPaymentNotificationIds] = useState<Set<string>>(new Set());

  // Column management
  const [userColumns, setUserColumns] = useState<UserColumnConfig[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem(USER_STORAGE_KEY);
        const version = localStorage.getItem(`${USER_STORAGE_KEY}-v`);
        // The Notifications column was replaced by mailing lists (/admin/mailing-lists).
        if (saved && version === USER_STORAGE_VERSION) {
          return (JSON.parse(saved) as UserColumnConfig[]).filter((col) => col.key !== 'paymentNotifications');
        }
      } catch {}
    }
    return defaultUserColumns;
  });
  const [isResizing, setIsResizing] = useState<{ column: UserColKey; startX: number; startWidth: number } | null>(null);
  const [draggedColumn, setDraggedColumn] = useState<UserColKey | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<UserColKey | null>(null);
  
  // Counteragents list for binding
  const [counteragents, setCounterAgents] = useState<CounterAgent[]>([]);
  const [updatingCounterAgentIds, setUpdatingCounterAgentIds] = useState<Set<string>>(new Set());

  // Module access dialog state
  const [showModulesDialog, setShowModulesDialog] = useState(false);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [modules, setModules] = useState<Module[]>([]);
  const [selectedModules, setSelectedModules] = useState<Set<string>>(new Set());
  const [savingModules, setSavingModules] = useState(false);

  // Edit user dialog state
  const [showEditDialog, setShowEditDialog] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [editForm, setEditForm] = useState({ name: '', email: '' });
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    fetchUsers();
    fetchCounterAgents();
  }, []);

  // Persist column config
  useEffect(() => {
    localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(userColumns));
    localStorage.setItem(`${USER_STORAGE_KEY}-v`, USER_STORAGE_VERSION);
  }, [userColumns]);

  // Resize mouse events
  useEffect(() => {
    if (!isResizing) {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      return;
    }
    const onMove = (e: MouseEvent) => {
      const diff = e.clientX - isResizing.startX;
      const newWidth = Math.max(80, isResizing.startWidth + diff);
      setUserColumns(cols =>
        cols.map(c => (c.key === isResizing.column ? { ...c, width: newWidth } : c)),
      );
    };
    const onUp = () => setIsResizing(null);
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    return () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };
  }, [isResizing]);

  const toggleUserColumnVisibility = (key: UserColKey) =>
    setUserColumns(cols => cols.map(c => (c.key === key ? { ...c, visible: !c.visible } : c)));

  const handleColDragStart = (e: React.DragEvent<HTMLTableCellElement>, key: UserColKey) => {
    setDraggedColumn(key);
    e.dataTransfer.effectAllowed = 'move';
  };
  const handleColDragOver = (e: React.DragEvent<HTMLTableCellElement>, key: UserColKey) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (draggedColumn && draggedColumn !== key) setDragOverColumn(key);
  };
  const handleColDragLeave = () => setDragOverColumn(null);
  const handleColDrop = (e: React.DragEvent<HTMLTableCellElement>, targetKey: UserColKey) => {
    e.preventDefault();
    if (!draggedColumn || draggedColumn === targetKey) {
      setDraggedColumn(null);
      setDragOverColumn(null);
      return;
    }
    const from = userColumns.findIndex(c => c.key === draggedColumn);
    const to = userColumns.findIndex(c => c.key === targetKey);
    if (from === -1 || to === -1) return;
    const next = [...userColumns];
    const [removed] = next.splice(from, 1);
    next.splice(to, 0, removed);
    setUserColumns(next);
    setDraggedColumn(null);
    setDragOverColumn(null);
  };
  const handleColDragEnd = () => { setDraggedColumn(null); setDragOverColumn(null); };

  const visibleUserColumns = useMemo(() => userColumns.filter(c => c.visible), [userColumns]);

  const fetchCounterAgents = async () => {
    try {
      const response = await fetch('/api/counteragents?is_emploee=true');
      if (response.ok) {
        const data = await response.json();
        setCounterAgents(data);
      }
    } catch (error) {
      console.error('Failed to fetch counteragents:', error);
    }
  };

  const fetchUsers = async () => {
    try {
      const response = await fetch('/api/users');
      if (response.ok) {
        const data = await response.json();
        setUsers(data);
      }
    } catch (error) {
      console.error('Failed to fetch users:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleExportXlsx = () => {
    if (filteredUsers.length === 0) return;
    setIsExporting(true);
    try {
      const fileName = `users_${new Date().toISOString().slice(0, 10)}.xlsx`;
      exportRowsToXlsx({
        rows: filteredUsers,
        columns: [
          { key: 'name', label: 'Name' },
          { key: 'email', label: 'Email' },
          { key: 'role', label: 'Role' },
          { key: 'isAuthorized', label: 'Authorized' },
          { key: 'authorizedAt', label: 'Authorized At' },
          { key: 'authorizedBy', label: 'Authorized By' },
          { key: 'emailVerified', label: 'Email Verified' },
        ],
        fileName,
        sheetName: 'Users',
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUser.email) {
      alert(lt('Email is required'));
      return;
    }

    setAddingUser(true);
    try {
      const response = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newUser),
      });

      if (response.ok) {
        const createdUser = await response.json();
        setUsers([...users, createdUser]);
        setNewUser({ email: '', name: '', role: 'user' });
        setShowAddForm(false);
        alert(lt('User added successfully!'));
      } else {
        const error = await response.json();
        alert(error.error || lt('Failed to add user'));
      }
    } catch (error) {
      console.error('Failed to add user:', error);
      alert(lt('Failed to add user'));
    } finally {
      setAddingUser(false);
    }
  };

  const handleDeleteUser = async (userId: string) => {
    if (!confirm(lt('Are you sure you want to delete this user?'))) {
      return;
    }

    try {
      const response = await fetch(`/api/users?id=${userId}`, {
        method: 'DELETE',
      });

      if (response.ok) {
        setUsers(users.filter(u => u.id !== userId));
        alert(lt('User deleted successfully!'));
      } else {
        const error = await response.json();
        alert(error.error || lt('Failed to delete user'));
      }
    } catch (error) {
      console.error('Failed to delete user:', error);
      alert(lt('Failed to delete user'));
    }
  };

  const handleAuthorizationToggle = async (userId: string, currentStatus: boolean) => {
    try {
      const response = await fetch(`/api/users?id=${userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isAuthorized: !currentStatus }),
      });

      if (response.ok) {
        const updatedUser = await response.json();
        setUsers(users.map(u => u.id === userId ? updatedUser : u));
      }
    } catch (error) {
      console.error('Failed to update authorization:', error);
      alert(lt('Failed to update user authorization'));
    }
  };

  const handleRoleChange = async (userId: string, newRole: string) => {
    try {
      const response = await fetch(`/api/users?id=${userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: newRole }),
      });

      if (response.ok) {
        const updatedUser = await response.json();
        setUsers(users.map(u => u.id === userId ? updatedUser : u));
      }
    } catch (error) {
      console.error('Failed to update role:', error);
      alert(lt('Failed to update user role'));
    }
  };

  const handlePaymentNotificationsToggle = async (userId: string, currentStatus: boolean) => {
    const nextStatus = !currentStatus;

    setUpdatingPaymentNotificationIds((currentIds) => {
      const nextIds = new Set(currentIds);
      nextIds.add(userId);
      return nextIds;
    });
    setUsers((currentUsers) =>
      currentUsers.map((user) =>
        user.id === userId ? { ...user, paymentNotifications: nextStatus } : user
      )
    );

    try {
      const response = await fetch(`/api/users?id=${userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paymentNotifications: nextStatus }),
      });

      if (response.ok) {
        const updatedUser = await response.json();
        setUsers((currentUsers) =>
          currentUsers.map((user) => (user.id === userId ? updatedUser : user))
        );
      } else {
        const error = await response.json().catch(() => null);
        setUsers((currentUsers) =>
          currentUsers.map((user) =>
            user.id === userId ? { ...user, paymentNotifications: currentStatus } : user
          )
        );
        alert(error?.error || lt('Failed to update payment notifications'));
      }
    } catch (error) {
      console.error('Failed to update payment notifications:', error);
      setUsers((currentUsers) =>
        currentUsers.map((user) =>
          user.id === userId ? { ...user, paymentNotifications: currentStatus } : user
        )
      );
      alert(lt('Failed to update payment notifications'));
    } finally {
      setUpdatingPaymentNotificationIds((currentIds) => {
        const nextIds = new Set(currentIds);
        nextIds.delete(userId);
        return nextIds;
      });
    }
  };

  const handleCounterAgentChange = async (userId: string, counteragentUuid: string | null) => {
    setUpdatingCounterAgentIds((ids) => { const next = new Set(ids); next.add(userId); return next; });
    setUsers((current) =>
      current.map((u) => (u.id === userId ? { ...u, counteragentUuid } : u))
    );
    try {
      const response = await fetch(`/api/users?id=${userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ counteragentUuid }),
      });
      if (response.ok) {
        const updatedUser = await response.json();
        setUsers((current) => current.map((u) => (u.id === userId ? updatedUser : u)));
      } else {
        const err = await response.json().catch(() => null);
        alert(err?.error || lt('Failed to update counteragent binding'));
        setUsers((current) =>
          current.map((u) => (u.id === userId ? { ...u, counteragentUuid: u.counteragentUuid } : u))
        );
      }
    } catch (error) {
      console.error('Failed to update counteragent binding:', error);
      alert(lt('Failed to update counteragent binding'));
    } finally {
      setUpdatingCounterAgentIds((ids) => { const next = new Set(ids); next.delete(userId); return next; });
    }
  };

  const handleOpenModulesDialog = async (user: User) => {
    setSelectedUser(user);
    setShowModulesDialog(true);
    
    try {
      // Fetch all modules
      const modulesResponse = await fetch('/api/modules?activeOnly=true');
      if (modulesResponse.ok) {
        const modulesData = await modulesResponse.json();
        setModules(modulesData);
      }
      
      // Fetch user's current permissions
      const permissionsResponse = await fetch(`/api/permissions/users?userId=${user.id}`);
      if (permissionsResponse.ok) {
        const permissions = await permissionsResponse.json();
        // Extract feature UUIDs from permissions
        const featureUuids = new Set<string>(
          permissions
            .map((p: UserPermission) => p.moduleFeature?.uuid)
            .filter((uuid: any): uuid is string => Boolean(uuid))
        );
        setSelectedModules(featureUuids);
      }
    } catch (error) {
      console.error('Failed to load module data:', error);
    }
  };

  const handleToggleModule = (featureUuid: string) => {
    const newSelected = new Set(selectedModules);
    if (newSelected.has(featureUuid)) {
      newSelected.delete(featureUuid);
    } else {
      newSelected.add(featureUuid);
    }
    setSelectedModules(newSelected);
  };

  const handleSaveModuleAccess = async () => {
    if (!selectedUser) return;
    
    setSavingModules(true);
    try {
      // Fetch current permissions to get permission UUIDs for deletion
      const permissionsResponse = await fetch(`/api/permissions/users?userId=${selectedUser.id}`);
      const currentPermissions = permissionsResponse.ok ? await permissionsResponse.json() : [];
      const permissionsByFeatureUuid = new Map<string, string>(
        currentPermissions
          .map((p: UserPermission) => [p.moduleFeature?.uuid, p.uuid] as const)
          .filter((entry: readonly [unknown, unknown]): entry is [string, string] => Boolean(entry[0] && entry[1]))
      );

      // Grant access to selected features
      const grantPromises = Array.from(selectedModules).map(featureUuid => {
        // Only grant if not already granted
        if (!permissionsByFeatureUuid.has(featureUuid)) {
          return fetch('/api/permissions/users', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              userId: selectedUser.id,
              moduleFeatureUuid: featureUuid,
            }),
          });
        }
        return Promise.resolve(new Response(null, { status: 200 }));
      });

      // Revoke access to unselected features
      const revokePromises = Array.from(permissionsByFeatureUuid.entries())
        .filter(([featureUuid]) => !selectedModules.has(featureUuid))
        .map(([, permissionUuid]) =>
          fetch(`/api/permissions/users?uuid=${String(permissionUuid)}`, {
            method: 'DELETE',
          })
        );

      await Promise.all([...grantPromises, ...revokePromises]);
      
      setShowModulesDialog(false);
      alert(lt('Feature access updated successfully!'));
    } catch (error) {
      console.error('Failed to update feature access:', error);
      alert(lt('Failed to update feature access'));
    } finally {
      setSavingModules(false);
    }
  };

  const handleOpenEditDialog = (user: User) => {
    setEditingUser(user);
    setEditForm({ name: user.name || '', email: user.email || '' });
    setShowEditDialog(true);
  };

  const handleSaveUserEdit = async () => {
    if (!editingUser) return;
    
    if (!editForm.email.trim()) {
      alert(lt('Email is required'));
      return;
    }

    setSavingEdit(true);
    try {
      const response = await fetch(`/api/users?id=${editingUser.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: editForm.name.trim(),
          email: editForm.email.trim(),
        }),
      });

      if (response.ok) {
        const updatedUser = await response.json();
        setUsers(users.map(u => u.id === editingUser.id ? updatedUser : u));
        setShowEditDialog(false);
        alert(lt('User updated successfully!'));
      } else {
        const error = await response.json();
        alert(error.error || lt('Failed to update user'));
      }
    } catch (error) {
      console.error('Failed to update user:', error);
      alert(lt('Failed to update user'));
    } finally {
      setSavingEdit(false);
    }
  };

  const filteredUsers = users.filter(user =>
    user.email?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    user.name?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  if (session?.user?.role !== 'system_admin') {
    return (
      <div className="p-8 text-center">
        <p className="text-destructive">{lt('Access denied. System Administrator role required.')}</p>
      </div>
    );
  }

  if (loading) {
    return <div className="p-8 text-center">{lt('Loading users...')}</div>;
  }

  return (
    <div className="space-y-4 p-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">{lt('User Management')}</h1>
          <p className="text-sm text-muted-foreground">
            {lt('Manage user access and roles for the application')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleExportXlsx}
            disabled={isExporting || filteredUsers.length === 0}
          >
            <Download className="h-4 w-4 mr-2" />
            {isExporting ? lt('Exporting...') : lt('Export XLSX')}
          </Button>
          <Button onClick={() => setShowAddForm(!showAddForm)}>
            {showAddForm ? lt('Cancel') : lt('Add User')}
          </Button>
        </div>
      </div>

      {showAddForm && (
        <div className="rounded-md border p-4 bg-muted/50">
          <form onSubmit={handleAddUser} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label htmlFor="email">{lt('Email *')}</Label>
                <Input
                  id="email"
                  type="email"
                  placeholder={lt('user@example.com')}
                  value={newUser.email}
                  onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="name">{lt('Name (Optional)')}</Label>
                <Input
                  id="name"
                  type="text"
                  placeholder={lt('John Doe')}
                  value={newUser.name}
                  onChange={(e) => setNewUser({ ...newUser, name: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="role">{lt('Role')}</Label>
                <Select
                  value={newUser.role}
                  onValueChange={(value) => setNewUser({ ...newUser, role: value })}
                >
                  <SelectTrigger id="role">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="user">{lt('User')}</SelectItem>
                    <SelectItem value="admin">{lt('Admin')}</SelectItem>
                    <SelectItem value="system_admin">{lt('System Admin')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <Button type="submit" disabled={addingUser}>
              {addingUser ? lt('Adding...') : lt('Add User')}
            </Button>
          </form>
        </div>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        <Input
          placeholder={lt('Search by email or name...')}
          value={searchTerm}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSearchTerm(e.target.value)}
          className="max-w-sm"
        />
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm">
              <Settings className="h-4 w-4 mr-2" />
              <T k="toolbar.columns" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-52">
            <div className="space-y-2">
              <h4 className="font-medium text-sm">{lt('Toggle Columns')}</h4>
              {userColumns.map(col => (
                <div key={col.key} className="flex items-center space-x-2">
                  <Checkbox
                    id={`ucol-${col.key}`}
                    checked={col.visible}
                    onCheckedChange={() => toggleUserColumnVisibility(col.key)}
                  />
                  <Label htmlFor={`ucol-${col.key}`} className="text-sm cursor-pointer">
                    <ColumnName label={col.label} />
                  </Label>
                </div>
              ))}
            </div>
          </PopoverContent>
        </Popover>
      </div>

      <div className="rounded-md border overflow-hidden">
        <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              {visibleUserColumns.map(col => (
                <TableHead
                  key={col.key}
                  draggable={!isResizing}
                  onDragStart={e => handleColDragStart(e, col.key)}
                  onDragOver={e => handleColDragOver(e, col.key)}
                  onDragLeave={handleColDragLeave}
                  onDrop={e => handleColDrop(e, col.key)}
                  onDragEnd={handleColDragEnd}
                  className={[
                    'bg-muted/50 relative select-none',
                    draggedColumn === col.key ? 'opacity-50' : '',
                    dragOverColumn === col.key ? 'border-l-4 border-l-blue-500' : '',
                  ].join(' ')}
                  style={{ width: col.width, minWidth: col.width }}
                >
                  <ColumnName label={col.label} />
                  {/* Resize handle */}
                  <div
                    className="absolute top-0 bottom-0 z-30 w-3 cursor-col-resize"
                    style={{ right: '-6px' }}
                    draggable={false}
                    onMouseDown={e => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsResizing({ column: col.key, startX: e.clientX, startWidth: col.width });
                    }}
                    onClick={e => e.stopPropagation()}
                  />
                </TableHead>
              ))}
              <TableHead className="bg-muted/50"><ColumnName label="Actions" /></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredUsers.map((user) => {
              const canTogglePaymentNotifications = user.isAuthorized && Boolean(user.email);
              const isUpdatingPaymentNotifications = updatingPaymentNotificationIds.has(user.id);

              const renderUserCell = (key: UserColKey) => {
                switch (key) {
                  case 'email':
                    return <TableCell key={key} className="font-medium" style={{ width: userColumns.find(c=>c.key===key)?.width }}>{user.email}</TableCell>;
                  case 'name':
                    return <TableCell key={key} style={{ width: userColumns.find(c=>c.key===key)?.width }}>{user.name || '-'}</TableCell>;
                  case 'counteragent':
                    return (
                      <TableCell key={key} style={{ width: userColumns.find(c=>c.key===key)?.width }}>
                        <Combobox
                          value={user.counteragentUuid ?? ''}
                          onValueChange={(value) =>
                            handleCounterAgentChange(user.id, value || null)
                          }
                          options={[
                            { value: '', label: '— none —' },
                            ...counteragents.map((ca) => ({
                              value: ca.counteragent_uuid,
                              label: ca.counteragent || ca.name || ca.counteragent_uuid,
                              keywords: `${ca.counteragent} ${ca.name}`.toLowerCase()
                            }))
                          ]}
                          placeholder={lt('Select counteragent...')}
                          searchPlaceholder={lt('Search counteragents...')}
                          disabled={updatingCounterAgentIds.has(user.id)}
                          className="w-[200px]"
                          triggerClassName="w-[200px]"
                        />
                      </TableCell>
                    );
                  case 'role':
                    return (
                      <TableCell key={key} style={{ width: userColumns.find(c=>c.key===key)?.width }}>
                        <Select
                          value={user.role}
                          onValueChange={(value: string) => handleRoleChange(user.id, value)}
                          disabled={session?.user?.email === user.email}
                        >
                          <SelectTrigger className="w-[140px]">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="user">{lt('User')}</SelectItem>
                            <SelectItem value="admin">{lt('Admin')}</SelectItem>
                            <SelectItem value="system_admin">{lt('System Admin')}</SelectItem>
                          </SelectContent>
                        </Select>
                      </TableCell>
                    );
                  case 'isAuthorized':
                    return (
                      <TableCell key={key} style={{ width: userColumns.find(c=>c.key===key)?.width }}>
                        <div className="flex items-center space-x-2">
                          <Switch
                            checked={user.isAuthorized}
                            onCheckedChange={() => handleAuthorizationToggle(user.id, user.isAuthorized)}
                            disabled={session?.user?.email === user.email}
                          />
                          {user.isAuthorized ? (
                            <Badge variant="default">{lt('Authorized')}</Badge>
                          ) : (
                            <Badge variant="destructive">{lt('Unauthorized')}</Badge>
                          )}
                        </div>
                      </TableCell>
                    );
                  case 'paymentNotifications':
                    return (
                      <TableCell key={key} style={{ width: userColumns.find(c=>c.key===key)?.width }}>
                        <div className="flex items-center space-x-2">
                          <button
                            type="button"
                            onClick={() => handlePaymentNotificationsToggle(user.id, user.paymentNotifications)}
                            disabled={!canTogglePaymentNotifications || isUpdatingPaymentNotifications}
                            className="flex items-center space-x-2 disabled:cursor-not-allowed disabled:opacity-60"
                            aria-label={user.paymentNotifications ? lt('Disable payment notifications') : lt('Enable payment notifications')}
                          >
                            {user.paymentNotifications ? (
                              <Bell className="h-4 w-4 text-green-600" />
                            ) : (
                              <BellOff className="h-4 w-4 text-gray-400" />
                            )}
                            {user.paymentNotifications ? (
                              <Badge variant="default" className="text-xs">
                                {isUpdatingPaymentNotifications ? lt('Saving...') : lt('Enabled')}
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="text-xs">
                                {isUpdatingPaymentNotifications
                                  ? lt('Saving...')
                                  : !user.isAuthorized
                                    ? lt('Requires Authorization')
                                    : !user.email
                                      ? lt('No Email')
                                      : lt('Disabled')}
                              </Badge>
                            )}
                          </button>
                          <Switch
                            checked={user.paymentNotifications}
                            onCheckedChange={() => handlePaymentNotificationsToggle(user.id, user.paymentNotifications)}
                            disabled={!canTogglePaymentNotifications || isUpdatingPaymentNotifications}
                          />
                        </div>
                      </TableCell>
                    );
                  case 'authorizedBy':
                    return <TableCell key={key} className="text-sm text-muted-foreground" style={{ width: userColumns.find(c=>c.key===key)?.width }}>{user.authorizedBy || '-'}</TableCell>;
                  case 'authorizedAt':
                    return (
                      <TableCell key={key} className="text-sm text-muted-foreground" style={{ width: userColumns.find(c=>c.key===key)?.width }}>
                        {user.authorizedAt ? new Date(user.authorizedAt).toLocaleDateString() : '-'}
                      </TableCell>
                    );
                  default:
                    return null;
                }
              };

              return (
              <TableRow key={user.id}>
                {visibleUserColumns.map(col => renderUserCell(col.key))}
                <TableCell>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleOpenEditDialog(user)}
                      disabled={session?.user?.email === user.email}
                      title={lt('Edit user name and email')}
                    >
                      <Edit2 className="h-3 w-3 mr-1" />
                      {lt('Edit')}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleOpenModulesDialog(user)}
                      disabled={!user.isAuthorized}
                    >
                      <Shield className="h-3 w-3 mr-1" />
                      {lt('Features')}
                    </Button>
                    {session?.user?.email === user.email ? (
                      <span className="text-xs text-muted-foreground">{lt('(You)')}</span>
                    ) : (
                      <Button
                        variant="destructive"
                        size="sm"
                        onClick={() => handleDeleteUser(user.id)}
                      >
                        {lt('Delete')}
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
              );
            })}
          </TableBody>
        </Table>
        </div>
      </div>

      <div className="text-sm text-muted-foreground">
        {lt('Total users:')}{' '}{filteredUsers.length}
      </div>

      {/* Module Access Dialog */}
      {showModulesDialog && selectedUser && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 w-full max-w-4xl max-h-[80vh] overflow-y-auto">
            <div className="mb-6">
              <h2 className="text-xl font-semibold">{lt('Feature Access Control')}</h2>
              <p className="text-sm text-muted-foreground mt-2">
                {lt('Select which features')}{' '}<strong>{selectedUser.name || selectedUser.email}</strong>{' '}{lt('can use')}
              </p>
            </div>

            {modules.length === 0 ? (
              <div className="text-center py-8 text-gray-500">
                {lt('No modules/features available. Create modules first in the Module Management page.')}
              </div>
            ) : (
              <div className="space-y-6">
                {modules.map((module) => (
                  <div key={module.uuid} className="border rounded-lg p-4">
                    <h3 className="font-semibold text-gray-900 mb-4">{module.name}</h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {module.ModuleFeature.map((feature) => (
                        <label
                          key={feature.uuid}
                          className="flex items-start gap-3 p-3 rounded border border-gray-200 hover:bg-gray-50 cursor-pointer transition"
                        >
                          <Checkbox
                            checked={selectedModules.has(feature.uuid)}
                            onCheckedChange={() => handleToggleModule(feature.uuid)}
                            className="mt-1"
                          />
                          <div className="flex-1 min-w-0">
                            <div className="font-medium text-sm text-gray-900">{feature.name}</div>
                            <div className="text-xs text-gray-500 mt-1">{feature.key}</div>
                          </div>
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-between items-center mt-8 pt-6 border-t">
              <div className="text-sm text-gray-600">
                {selectedModules.size}{' '}{lt('feature(s) enabled')}
              </div>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  onClick={() => setShowModulesDialog(false)}
                  disabled={savingModules}
                >
                  {lt('Cancel')}
                </Button>
                <Button
                  onClick={handleSaveModuleAccess}
                  disabled={savingModules}
                >
                  {savingModules ? lt('Saving...') : lt('Save')}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit User Dialog */}
      {showEditDialog && editingUser && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 w-full max-w-md">
            <div className="mb-6">
              <h2 className="text-xl font-semibold">{lt('Edit User')}</h2>
              <p className="text-sm text-muted-foreground mt-1">
                {lt('Update user parameters')}
              </p>
            </div>

            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="edit-name">{lt('Name')}</Label>
                <Input
                  id="edit-name"
                  type="text"
                  placeholder={lt('User name')}
                  value={editForm.name}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-email">{lt('Email *')}</Label>
                <Input
                  id="edit-email"
                  type="email"
                  placeholder={lt('user@example.com')}
                  value={editForm.email}
                  onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 mt-6 pt-4 border-t">
              <Button
                variant="outline"
                onClick={() => setShowEditDialog(false)}
                disabled={savingEdit}
              >
                {lt('Cancel')}
              </Button>
              <Button
                onClick={handleSaveUserEdit}
                disabled={savingEdit}
              >
                {savingEdit ? lt('Saving...') : lt('Save Changes')}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
