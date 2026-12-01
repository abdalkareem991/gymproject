<?php
declare(strict_types=1);

require_once __DIR__ . '/auth/common.php';

const PROFILE_PHOTO_DIRECTORY = __DIR__ . '/../../shared/uploads/profile-photos';
const PROFILE_PHOTO_URL_PREFIX = 'shared/uploads/profile-photos/';
const PROFILE_PHOTO_MAX_BYTES = 2097152;

/** Delete a previously uploaded profile photo owned by this application. */
function profile_delete_photo(?string $photoUrl): void
{
    if (!is_string($photoUrl) || !str_starts_with($photoUrl, PROFILE_PHOTO_URL_PREFIX)) {
        return;
    }

    $filename = basename($photoUrl);
    if (!preg_match('/^[a-f0-9]{32}\.(?:jpg|png|webp)$/', $filename)) {
        return;
    }

    $path = PROFILE_PHOTO_DIRECTORY . DIRECTORY_SEPARATOR . $filename;
    if (is_file($path)) {
        @unlink($path);
    }
}

/** Validate and store a profile photo using an unguessable server-generated filename. */
function profile_store_uploaded_photo(array $upload): string
{
    $temporaryPath = $upload['tmp_name'] ?? null;
    $fileSize = $upload['size'] ?? null;
    if (($upload['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
        throw new InvalidArgumentException('Choose a profile image smaller than 2 MB.');
    }
    if (!is_string($temporaryPath) || !is_uploaded_file($temporaryPath)
        || !is_numeric($fileSize) || (int) $fileSize < 1
        || (int) $fileSize > PROFILE_PHOTO_MAX_BYTES) {
        throw new InvalidArgumentException('Choose a profile image smaller than 2 MB.');
    }

    $image = @getimagesize($temporaryPath);
    $mime = (new finfo(FILEINFO_MIME_TYPE))->file($temporaryPath);
    $extensions = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp'];
    if (!is_array($image) || !isset($extensions[$mime]) || ($image['mime'] ?? null) !== $mime
        || $image[0] > 6000 || $image[1] > 6000) {
        throw new InvalidArgumentException('Use a valid JPG, PNG, or WebP profile image.');
    }

    if (!is_dir(PROFILE_PHOTO_DIRECTORY)
        && !mkdir(PROFILE_PHOTO_DIRECTORY, 0755, true)
        && !is_dir(PROFILE_PHOTO_DIRECTORY)) {
        throw new RuntimeException('Profile photo storage is unavailable.');
    }

    $filename = bin2hex(random_bytes(16)) . '.' . $extensions[$mime];
    $destination = PROFILE_PHOTO_DIRECTORY . DIRECTORY_SEPARATOR . $filename;
    if (!move_uploaded_file($temporaryPath, $destination)) {
        throw new RuntimeException('Profile photo could not be saved.');
    }

    return PROFILE_PHOTO_URL_PREFIX . $filename;
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if (!in_array($method, ['GET', 'POST'], true)) {
    header('Allow: GET, POST');
    json_error('Method not allowed.', 405);
}

if ($method === 'GET') {
    $user = auth_require_roles(['ADMIN', 'STAFF', 'TRAINER', 'MEMBER'], 'Sign in to manage your profile.');
    json_success(['profile' => $user]);
}

auth_require_csrf(true);
$user = auth_require_roles(['ADMIN', 'STAFF', 'TRAINER', 'MEMBER'], 'Sign in to manage your profile.');
$input = $_POST;
$name = trim((string) ($input['full_name'] ?? ''));
$phone = trim((string) ($input['phone'] ?? ''));
$currentPassword = $input['current_password'] ?? '';
$newPassword = $input['new_password'] ?? '';
$confirmPassword = $input['confirm_password'] ?? '';

if (mb_strlen($name) < 2 || mb_strlen($name) > 150) {
    json_error('Enter a name between 2 and 150 characters.', 422);
}
if ($phone !== '' && (mb_strlen($phone) > 32 || !preg_match('/^[+0-9().\-\s]+$/', $phone))) {
    json_error('Enter a valid phone number.', 422);
}
if (!is_string($currentPassword) || !is_string($newPassword) || !is_string($confirmPassword)) {
    json_error('Enter valid password values.', 422);
}
$changingPassword = $currentPassword !== '' || $newPassword !== '' || $confirmPassword !== '';
if ($changingPassword && ($currentPassword === '' || $newPassword === '' || $confirmPassword === '')) {
    json_error('Enter your current password, new password, and confirmation.', 422);
}
if ($changingPassword && (strlen($newPassword) < 10 || strlen($newPassword) > 72)) {
    json_error('Use a new password between 10 and 72 characters.', 422);
}
if ($changingPassword && !hash_equals($newPassword, $confirmPassword)) {
    json_error('The new password and confirmation do not match.', 422);
}

$uploadedPhotoUrl = null;
$oldPhotoUrl = null;
try {
    $pdo = db();
    $currentQuery = $pdo->prepare(
        'SELECT id, full_name, email, phone, photo_url, password_hash, role FROM users WHERE id = :id AND status = \'ACTIVE\' LIMIT 1'
    );
    $currentQuery->execute(['id' => $user['id']]);
    $current = $currentQuery->fetch();
    if (!$current || !in_array($current['role'], ['ADMIN', 'STAFF', 'TRAINER', 'MEMBER'], true)) {
        json_error('Your active account could not be found.', 401);
    }
    if ($changingPassword && !password_verify($currentPassword, (string) $current['password_hash'])) {
        json_error('Your current password is incorrect.', 422);
    }
    if (isset($_FILES['profile_photo']) && is_array($_FILES['profile_photo'])
        && ($_FILES['profile_photo']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE) {
        $uploadedPhotoUrl = profile_store_uploaded_photo($_FILES['profile_photo']);
    }

    $oldPhotoUrl = $current['photo_url'];
    $photoUrl = $uploadedPhotoUrl ?? $oldPhotoUrl;
    $updatedPasswordHash = $changingPassword
        ? password_hash($newPassword, PASSWORD_DEFAULT)
        : $current['password_hash'];

    $update = $pdo->prepare(
        'UPDATE users SET full_name = :full_name, phone = :phone, photo_url = :photo_url, '
        . 'password_hash = :password_hash, updated_at = CURRENT_TIMESTAMP WHERE id = :id'
    );
    $update->execute([
        'full_name' => $name,
        'phone' => $phone === '' ? null : $phone,
        'photo_url' => $photoUrl,
        'password_hash' => $updatedPasswordHash,
        'id' => $current['id'],
    ]);

    $updatedUser = array_merge($current, [
        'full_name' => $name,
        'phone' => $phone === '' ? null : $phone,
        'photo_url' => $photoUrl,
    ]);
    auth_start_session();
    if ($changingPassword) {
        session_regenerate_id(true);
    }
    $_SESSION['user'] = auth_public_user($updatedUser);
    session_write_close();

    if ($uploadedPhotoUrl !== null && $oldPhotoUrl !== $uploadedPhotoUrl) {
        profile_delete_photo($oldPhotoUrl);
    }
    json_success(['profile' => auth_public_user($updatedUser)], 'Profile updated successfully.');
} catch (InvalidArgumentException $exception) {
    if ($uploadedPhotoUrl !== null) {
        profile_delete_photo($uploadedPhotoUrl);
    }
    json_error($exception->getMessage(), 422);
} catch (PDOException $exception) {
    if ($uploadedPhotoUrl !== null) {
        profile_delete_photo($uploadedPhotoUrl);
    }
    if (in_array($exception->getCode(), ['23000', '23505'], true)) {
        json_error('This phone number is already used by another account.', 409);
    }
    error_log('Profile update failed: ' . $exception->getMessage());
    json_error('Your profile could not be updated right now.', 500);
} catch (Throwable $exception) {
    if ($uploadedPhotoUrl !== null) {
        profile_delete_photo($uploadedPhotoUrl);
    }
    error_log('Profile update failed: ' . $exception->getMessage());
    json_error('Your profile could not be updated right now.', 500);
}
