import * as React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ClipboardCheck,
  LayoutDashboard,
  LogOut,
  Moon,
  Shield,
  Sun,
  UserCircle2
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { ROLE_LABELS } from '@/lib/constants';

interface AppShellProps {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidthClass?: string;
}

export function AppShell({
  title,
  subtitle,
  children,
  maxWidthClass = 'max-w-7xl'
}: AppShellProps) {
  const { user, config, isAdmin, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = React.useState(false);

  React.useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  const handleLogout = async () => {
    setMenuOpen(false);
    await logout();
    navigate('/', { replace: true });
  };

  return (
    <div className="min-h-dvh w-full overflow-x-clip bg-background text-foreground">
      <header className="sticky top-0 z-30 border-b border-border bg-card/90 backdrop-blur-md">
        <div
          className={`mx-auto flex h-16 w-full ${maxWidthClass} items-center justify-between gap-2 sm:gap-3 px-3 sm:px-6`}
        >
          <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs">
              <Shield className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-sm font-semibold sm:text-base">{title}</h1>
                {config?.schoolName && (
                  <span className="hidden truncate text-xs text-muted-foreground md:inline">
                    • {config.schoolName}
                  </span>
                )}
              </div>
              {subtitle && (
                <p className="truncate text-xs text-muted-foreground">{subtitle}</p>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {isAdmin && (
              <nav className="hidden items-center gap-1 sm:flex" aria-label="Navigasi Portal">
                <Button
                  asChild
                  variant={location.pathname === '/admin' ? 'secondary' : 'ghost'}
                  size="sm"
                >
                  <Link to="/admin">
                    <LayoutDashboard className="h-4 w-4" />
                    Admin
                  </Link>
                </Button>
                <Button
                  asChild
                  variant={location.pathname === '/tatib' ? 'secondary' : 'ghost'}
                  size="sm"
                >
                  <Link to="/tatib">
                    <ClipboardCheck className="h-4 w-4" />
                    Tatib / UKS
                  </Link>
                </Button>
              </nav>
            )}

            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Beralih ke mode terang' : 'Beralih ke mode gelap'}
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>

            {user && (
              <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen} modal={false}>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className="gap-2">
                    <UserCircle2 className="h-4 w-4 shrink-0" />
                    <span className="hidden max-w-[140px] truncate sm:inline">{user.fullName}</span>
                    <Badge variant="secondary" className="hidden text-[10px] md:inline-flex">
                      {ROLE_LABELS[user.role]}
                    </Badge>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <DropdownMenuLabel>
                    <div className="truncate font-medium text-foreground">{user.fullName}</div>
                    <div className="truncate text-xs font-normal text-muted-foreground">
                      {user.id} • {ROLE_LABELS[user.role]}
                    </div>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {isAdmin && (
                    <>
                      <DropdownMenuItem
                        asChild
                        className="sm:hidden"
                        onSelect={() => setMenuOpen(false)}
                      >
                        <Link to="/admin">
                          <LayoutDashboard className="h-4 w-4" />
                          Dashboard Admin
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        asChild
                        className="sm:hidden"
                        onSelect={() => setMenuOpen(false)}
                      >
                        <Link to="/tatib">
                          <ClipboardCheck className="h-4 w-4" />
                          Portal Tatib / UKS
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuSeparator className="sm:hidden" />
                    </>
                  )}
                  <DropdownMenuItem
                    onSelect={() => void handleLogout()}
                    className="text-destructive focus:text-destructive"
                  >
                    <LogOut className="h-4 w-4" />
                    Keluar
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>
      </header>

      <main className={`mx-auto w-full min-w-0 ${maxWidthClass} px-3 py-5 sm:px-6 sm:py-6 pb-16`}>
        {children}
      </main>
    </div>
  );
}
