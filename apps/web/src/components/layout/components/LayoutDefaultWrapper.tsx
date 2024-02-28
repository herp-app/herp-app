
type Props = {
    children: React.ReactNode,
};


export default function LayoutDefaultWrapper(props: Props) {
    const {children} = props;

    return <>
            {children}
    </>
}