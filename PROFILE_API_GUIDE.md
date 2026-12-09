# Admin Profile APIs

Base URL: `http://localhost:5000/api/auth`

All profile routes require `Authorization: Bearer <JWT_TOKEN>`.

## Get profile
`GET /profile` (existing `GET /me` also works)

## Update admin profile
`PUT /profile` (alias `PUT /me`)

JSON body (either or both fields):
```json
{"name":"New Admin Name","email":"admin@example.com"}
```
Success: HTTP 200, `{ "ok": true, "message": "Profile updated successfully", "admin": { "id": "...", "name": "...", "email": "..." } }`.
Only an authenticated Admin account may update an Admin profile. Duplicate emails are rejected.

## Delete admin profile
`DELETE /profile` (alias `DELETE /me`)

JSON body:
```json
{"password":"your-current-password"}
```
Success: HTTP 200, `{ "ok": true, "message": "Admin profile deleted successfully. Please log out." }`.
The last admin cannot be deleted. Existing tokens for a deleted account fail subsequent authentication. Clear the frontend token and redirect to login after success.

## Change password (already available)
`PUT /password`

```json
{"currentPassword":"old-password","newPassword":"new-password-min-8-chars"}
```

Note: the backend's startup seed creates an admin from ADMIN_EMAIL and ADMIN_PASSWORD only when the Admin collection is empty. If the last admin needs removal, provision a replacement admin first.
