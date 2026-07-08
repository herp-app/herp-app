import type { SxProps } from '@mui/system';
import type { IUser } from 'herp-types';
import Avatar from '@mui/material/Avatar';
import { getHid } from '../../utils/helper';
import { assetPreviewUrl } from '../assets/assetUtils';

type Props = {
    user: IUser;
    className?: string;
    sx?: SxProps;
};

export default function UserAvatar(props: Props) {
    const { user } = props;

    // `avatar` is an Asset reference now (hid string or populated record).
    // Resolve it to the preview endpoint (small webp, served with the media
    // cookie); MUI falls back to the initial when the src is empty or errors.
    const hid = getHid(user.avatar);
    const src = hid ? assetPreviewUrl(hid) : undefined;

    return <Avatar
        {...props}
        src={src}
    >
        {user.realName[0]?.toUpperCase()}
    </Avatar>;
}
