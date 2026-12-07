Nexus is a League of Legends community platform for organizing in-house matches, tracking player performance, and comparing ranked and custom game data.

Nexus helps League of Legends players create and manage in-house games, run draft or auction-based team selection, review match history, and analyze champion and player performance. The service uses Riot account verification and match data to power statistics, build recommendations, and post-match analysis.

Nexus is a League of Legends community and match-management platform built for organized in-house games, tournaments, and player analytics.

Users can link their Riot accounts to verify identity, join or create rooms, participate in team selection flows such as auction or snake draft, select roles, and review completed matches. The platform also provides analytical views that compare ranked and custom games, show champion statistics, summarize player trends, and surface common builds and rune patterns.

We use Riot API data to support gameplay-related features only. Riot data powers account verification, match history display, match detail pages, timeline-based build analysis, champion statistics, and player comparison tools. The goal is to help players understand performance differences between ranked and custom games, improve match organization, and review game outcomes in one place.

Nexus does not use Riot data for unrelated purposes. Riot data is only used to operate the service features described above.

We use Riot API data for:
Summoner and account verification
Match history retrieval
Match detail display
Match timeline analysis
Champion and role statistics
Ranked vs custom game comparison
Build and rune trend analysis
Post-match review and analytics

We store only the data needed to provide the service:
Linked Riot account identifiers
Match metadata and normalized match participants
Aggregated champion statistics
Timeline-derived summaries for build analysis
Player-facing analysis results such as champion trends and build lists

We do not use Riot data for advertising, resale, or unrelated profiling.

We retain normalized match records and aggregated analytics so users can review historical performance over time. Raw Riot match cache data is kept only as long as needed for operational processing and can be cleaned up after normalization. If data deletion is needed, we can remove linked account and user-owned analysis data from the service.

Nexus gives players a place to:
Organize in-house games more efficiently
Compare ranked and custom game performance
See champion statistics and build patterns
Review match history and timeline details
Support clan or community play with structured match sessions

League of Legends in-house match management and analytics platform. Link your Riot account, organize team selection, review match history, and compare ranked vs custom performance.

Riot data is used only to provide gameplay and analytics features inside Nexus. We do not use it for advertising or unrelated data processing.

Support email: nexuscshelper@gmail.com
Developer email: mangovehicle21@gmail.com

Nexus is a League of Legends community platform for organizing in-house matches, tracking player performance, and comparing ranked and custom game data.

We use Riot API data to verify linked accounts, retrieve match history and match details, analyze match timelines for build insights, and generate champion and player statistics. The service also supports room-based match management, team selection flows, and post-match review.

Riot data is used only to support gameplay-related features and analytics inside the platform. We do not use it for advertising, resale, or unrelated profiling.

Nexus is a League of Legends community and match-management platform designed for organized in-house games, tournaments, and player analytics.

The service uses Riot API data to verify player identity, retrieve match history and match details, analyze timelines, and provide statistics such as champion performance, role trends, ranked versus custom comparisons, and build recommendations.

Riot data is used solely to support the features of the platform. It is not used for advertising or unrelated purposes.

Nexus Desktop (Windows companion app)

Nexus Desktop is an optional Windows app that shows the Nexus website and reads the local League Client API (LCU) on the user's own PC. It is read-only: it only issues GET requests and subscribes to client events (gameflow phase, lobby, champion select session). It never performs client actions such as picking, banning, accepting queues, chatting, or dodging.

We use local client data for:
Showing in-house (custom game) champion select information next to the client, based on Nexus in-house history
Showing a live champion select scene on the user's own broadcast overlay
Detecting whether the client is connected

Champion select player identities are only used in custom game lobbies. In other queues the app drops player identifiers and names, and it never reveals names that the client hides (any player whose name visibility is not VISIBLE is treated as anonymous).

The app authenticates to Nexus with a per-device key that the user can revoke at any time from their Nexus settings.
