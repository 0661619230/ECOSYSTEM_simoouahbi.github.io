import { useCallback, useEffect, useState } from 'react';
import './SocialFollowWidget.css';

export const FAMILY_AUTH_API_BASE_URL = (
  import.meta.env.VITE_FAMILY_AUTH_API_URL?.trim()
  || 'https://simoouahbi-family-auth.simoouahbi-412.workers.dev'
).replace(/\/+$/, '');

const API_BASE = FAMILY_AUTH_API_BASE_URL;
const REQUEST_REFRESH_INTERVAL_MS = 30_000;
const NETWORK_SITES = [
  { login: 'ADALIGO', label: 'ADALIGO', url: 'https://adaligo.github.io/' },
  { login: 'ADAMGHALIOUAHBI', label: 'Adam Ghaliouahbi', url: 'https://adamghaliouahbi.github.io/' },
  { login: 'brandysocialsae', label: 'Brandy Socials', url: 'https://brandysocialsae.github.io/' },
  { login: 'KhadijaChahmoud', label: 'Khadija Chahmoud', url: 'https://khadijachahmoud.github.io/' },
  { login: 'KhadijaDaughter', label: 'Khadija Daughter', url: 'https://khadijadaughter.github.io/' },
  { login: 'khadijaSon', label: 'Khadija Son', url: 'https://khadijason.github.io/' },
  { login: 'Marociasong', label: 'Marocia Song', url: 'https://marociasong.github.io/' },
  { login: 'NoaOuahbi', label: 'Noa Ouahbi', url: 'https://noaouahbi.github.io/' },
  { login: 'simoouahbi', label: 'Simoouahbi', url: 'https://simoouahbi.github.io/' },
  { login: 'simoouahbiGHALINOA', label: 'Simoouahbi GHALINOA', url: 'https://simoouahbighalinoa.github.io/' },
];

type Person = {
  username: string;
  displayName: string;
  avatarUrl: string;
  profileUrl: string;
};

type IncomingRequest = {
  id: string;
  createdAt: string;
  requester: Person;
};

type Overview = {
  target: {
    login: string;
    displayName: string;
    avatarUrl: string;
  };
  viewer: { username: string } | null;
  relation: 'self' | 'following' | 'pending' | 'none';
  followers: Person[];
  following: Person[];
  incomingRequests: IncomingRequest[];
};

async function responseError(response: Response): Promise<Error> {
  let detail = '';
  try {
    const body = await response.json() as { error?: string; message?: string };
    detail = body.message || body.error || '';
  } catch {
    // The server may return an empty or non-JSON error response.
  }
  return new Error(detail || `Request failed (${response.status}).`);
}

function PersonList({ title, people }: { title: string; people: Person[] }) {
  return (
    <section className="social-follow-list" aria-label={title}>
      <h4>{title} <span>{people.length}</span></h4>
      {people.length === 0 ? (
        <p className="social-follow-empty">No {title.toLowerCase()} yet.</p>
      ) : (
        <ul>
          {people.map((person) => (
            <li key={person.username}>
              <a href={person.profileUrl} target="_blank" rel="noreferrer">
                <img src={person.avatarUrl} alt="" loading="lazy" />
                <span>{person.displayName || person.username}</span>
                <small>@{person.username}</small>
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function SocialFollowWidget() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const isOwner = Boolean(
    overview?.viewer?.username
    && overview.target.login.toLowerCase() === overview.viewer.username.toLowerCase(),
  );

  const refreshOverview = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true);
    setError('');
    try {
      const response = await fetch(`${API_BASE}/api/social/overview`, {
        credentials: 'include',
      });
      if (!response.ok) throw await responseError(response);
      setOverview(await response.json() as Overview);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Unable to load follow information.');
    } finally {
      if (showLoading) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshOverview();
  }, [refreshOverview]);

  useEffect(() => {
    if (!isOwner) return;
    const refreshOwnerInbox = () => {
      if (document.visibilityState === 'visible') void refreshOverview(false);
    };
    const intervalId = window.setInterval(refreshOwnerInbox, REQUEST_REFRESH_INTERVAL_MS);
    document.addEventListener('visibilitychange', refreshOwnerInbox);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', refreshOwnerInbox);
    };
  }, [isOwner, refreshOverview]);

  const runAction = async (url: string, init: RequestInit, successMessage: string) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch(`${API_BASE}${url}`, { ...init, credentials: 'include' });
      if (response.status === 409) {
        await refreshOverview();
        setNotice('This follow request is already pending or your relationship has changed. Your status was refreshed.');
        return;
      }
      if (!response.ok) throw await responseError(response);
      await refreshOverview();
      setNotice(successMessage);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'The follow action could not be completed.');
    } finally {
      setBusy(false);
    }
  };

  const loginUrl = `${API_BASE}/auth/github?return_to=${encodeURIComponent(`${window.location.origin}${window.location.pathname}`)}`;
  const sitesToBrowse = NETWORK_SITES.filter((site) =>
    site.login.toLowerCase() !== overview?.target.login.toLowerCase()
    && site.login.toLowerCase() !== overview?.viewer?.username.toLowerCase(),
  );

  return (
    <section className="social-follow-widget" aria-labelledby="social-follow-title">
      <div className="social-follow-heading">
        <div>
          <h3 id="social-follow-title">{isOwner ? 'Your follow network' : 'Follow this site'}</h3>
          <p>{overview
            ? isOwner
              ? `You own this site as @${overview.target.login}. Choose another site below to follow its owner.`
              : `This site belongs to @${overview.target.login}; follow requests go to this account.`
            : 'Follow the owner of the site you are visiting in the shared repository network.'}</p>
          {overview?.viewer && (
            <p className="social-follow-identity">Signed in as @{overview.viewer.username}</p>
          )}
        </div>
        {overview && (
          <div className="social-follow-counts" aria-label="Follow counts">
            <span><strong>{overview.followers.length}</strong> followers</span>
            <span><strong>{overview.following.length}</strong> following</span>
          </div>
        )}
      </div>

      <div className="social-follow-controls">
        {loading && !overview ? (
          <p role="status">Loading follow information…</p>
        ) : overview?.relation === 'self' ? (
          <span className="social-follow-self">You cannot follow your own account.</span>
        ) : overview?.relation === 'following' ? (
          <button className="secondary-button" type="button" disabled={busy} onClick={() => void runAction('/api/social/follow', { method: 'DELETE' }, `You no longer follow @${overview.target.login}.`)}>
            {busy ? 'Updating…' : `Following @${overview.target.login} · Unfollow`}
          </button>
        ) : overview?.relation === 'pending' ? (
          <button className="secondary-button" type="button" disabled={busy} onClick={() => void runAction('/api/social/follow', { method: 'DELETE' }, `Your request to @${overview.target.login} was canceled.`)}>
            {busy ? 'Updating…' : `Request to @${overview.target.login} pending · Cancel`}
          </button>
        ) : overview?.viewer ? (
          <button className="primary-button" type="button" disabled={busy} onClick={() => void runAction('/api/social/requests', { method: 'POST' }, `Follow request sent to @${overview.target.login}.`)}>
            {busy ? 'Sending…' : `Follow @${overview.target.login}`}
          </button>
        ) : (
          <a className="primary-button" href={loginUrl}>Sign in with GitHub to follow</a>
        )}
        {loading && overview && <span className="social-follow-refreshing" role="status">Refreshing…</span>}
      </div>

      {error && (
        <div className="social-follow-error" role="alert">
          <span>{error}</span>
          <button className="secondary-button" type="button" disabled={loading} onClick={() => void refreshOverview()}>Retry</button>
        </div>
      )}
      {notice && <p className="social-follow-notice" role="status">{notice}</p>}

      {overview && isOwner && overview.incomingRequests.length > 0 && (
        <div className="social-follow-incoming-alert" role="status" aria-live="polite">
          <div>
            <strong>{overview.incomingRequests.length} follow request{overview.incomingRequests.length === 1 ? '' : 's'} waiting</strong>
            <span>Accept to add a follower, or decline to dismiss the request.</span>
          </div>
          <a href="#social-follow-requests">Review requests</a>
        </div>
      )}
      {overview?.relation === 'pending' && (
        <p className="social-follow-pending-note" role="status">
          Your request is waiting for @{overview.target.login}. You will appear in Following after the owner accepts; cancel above to withdraw it.
        </p>
      )}

      {overview && (
        <div className="social-follow-details">
          <PersonList title="Followers" people={overview.followers} />
          <PersonList title="Following" people={overview.following} />
          {isOwner && (
            <section id="social-follow-requests" className="social-follow-list social-follow-requests" aria-label="Incoming follow requests">
              <h4>Incoming requests <span>{overview.incomingRequests.length}</span></h4>
              <p className="social-follow-request-help">Accept a request to add the person as a follower. Declining removes it from this inbox.</p>
              {overview.incomingRequests.length === 0 ? (
                <p className="social-follow-empty">No pending requests.</p>
              ) : (
                <ul>
                  {overview.incomingRequests.map((request) => (
                    <li key={request.id} className="social-follow-request">
                      <a href={request.requester.profileUrl} target="_blank" rel="noreferrer">
                        <img src={request.requester.avatarUrl} alt="" loading="lazy" />
                        <span>{request.requester.displayName || request.requester.username}</span>
                        <small>@{request.requester.username}</small>
                      </a>
                      <div className="social-follow-request-actions">
                        <button className="primary-button" type="button" disabled={busy} onClick={() => void runAction(`/api/social/requests/${encodeURIComponent(request.id)}/respond`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'accept' }) }, 'Follow request accepted.')}>Accept</button>
                        <button className="secondary-button" type="button" disabled={busy} onClick={() => void runAction(`/api/social/requests/${encodeURIComponent(request.id)}/respond`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'decline' }) }, 'Follow request declined.')}>Decline</button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
      )}
      {overview && (
        <details className="social-follow-discover">
          <summary>Browse other sites to follow</summary>
          <p>Open a site and send a request there; its owner can accept or decline.</p>
          {sitesToBrowse.length === 0 ? (
            <p className="social-follow-empty">No other registered sites are available.</p>
          ) : (
            <ul>
              {sitesToBrowse.map((site) => (
                <li key={site.login}>
                  <a href={site.url}>
                    <span>{site.label}</span>
                    <small>@{site.login}</small>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </details>
      )}
    </section>
  );
}
