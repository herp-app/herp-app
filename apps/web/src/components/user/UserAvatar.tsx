import type { SxProps } from '@mui/system';
import type { IUser } from 'herp-types';
import Avatar from '@mui/material/Avatar';

type Props = {
    user: IUser;
    className?: string;
    sx?: SxProps;
};

export default function UserAvatar(props: Props) {
    const { user } = props;

  
  return <Avatar 
        {...props}
        src={user.avatar}
    >
        {user.realName[0].toUpperCase()}
    </Avatar>
}