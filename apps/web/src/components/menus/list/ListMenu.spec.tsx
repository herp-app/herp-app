import { act, screen, waitFor} from "@testing-library/react"
import ListMenu from "./ListMenu"
import {render} from '../../../../test/util/test-utils';
import IMenu from "../IMenu";

const loadingSkeleton_identifier = "list menu loading skeleton";
const listMenu_identifier = "list menu items";
const listItem_role = "listitem";
const listItem_identifier = "list menu item";
// According to https://testing-library.com/docs/react-testing-library/example-intro
// Do not use this resource: https://reactjs.org/docs/testing-recipes.html
describe("ListMenu", () =>{

    const exampleMenuItem: IMenu = {
        _hid: "someid",
        bundle: "systen",
        type: "menu",
        name: "testItem",
        label: "Test",
        action: {
            _hid: "someId",
            link:{
                _hid: "someIdAgain",
                bundle: "system",
                name: "entity",
                type: "entity",
            }
        }
    };

    it("renders loading skeleton when path length and menus length is null", async () => {

        const params = {
            menus : [],
            hid : "some hid",
            path: []
        }

        await act(async ()=>{
            render(<ListMenu menus={params.menus} hid={params.hid} path={params.path} />);

            await waitFor(() =>
                screen.getAllByTestId(loadingSkeleton_identifier),
            )
        });

        expect(screen.queryAllByRole(listItem_role).length).toBe(6);
        expect(screen.queryAllByTestId(listItem_identifier)).toBeNull;
        expect(screen.queryAllByTestId(loadingSkeleton_identifier)).toBeTruthy;
    })

    it("renders nothing when maxDepth is set and smaller than size of path", async () => {

        const params = {
            menus : [],
            maxDepth: 0 ,
            hid : "some hid",
            path: ["a path"]
        }
        
        await act(async ()=>{
            render(<ListMenu menus={params.menus} hid={params.hid} path={params.path} maxDepth={params.maxDepth} />);
        });

        expect(screen.queryByTestId(listMenu_identifier)).toBeNull();
    })

    it("renders nothing when maxDepth is set and equal path size", async () => {

        const params = {
            menus : [],
            maxDepth: 1 ,
            hid : "some hid",
            path: ["a path"]
        }
        
        await act(async ()=>{
            render(<ListMenu menus={params.menus} hid={params.hid} path={params.path} maxDepth={params.maxDepth} />);
        });

        expect(screen.queryAllByRole(listItem_role)).toHaveLength(0);
        expect(screen.queryByTestId(loadingSkeleton_identifier)).toBeNull;
        expect(screen.queryAllByTestId(listMenu_identifier)).toBeNull;
    })

    it("renders nothing when maxDepth is set and equal path size with different parameters", async () => {

        const params = {
            menus : [],
            maxDepth: 0,
            hid : "some hid",
            path: []
        }
        
        await act(async ()=>{
            render(<ListMenu menus={params.menus} hid={params.hid} path={params.path} maxDepth={params.maxDepth} />);
        });

        expect(screen.queryByTestId(listMenu_identifier)).toBeNull();
        expect(screen.queryByTestId(loadingSkeleton_identifier)).toBeNull();
    })

    it("renders empty menu list when 0 < pathLength < maxDepth and menus is well defined", async () => {

        const params: {
            menus: Array<IMenu>;
            maxDepth: number;
            hid: string;
            path: Array<string>;
        } = {
            menus : [
                exampleMenuItem
            ],
            maxDepth: 2,
            hid : exampleMenuItem._hid,
            path: ["path"]
        }
        
        await act(async () => {
            render(<ListMenu menus={params.menus} hid={params.hid} maxDepth={params.maxDepth} />);
        });

        expect(screen.queryByTestId(listMenu_identifier)).toBeTruthy;
        expect(screen.queryAllByRole(listItem_role)).toHaveLength(0);
    });

    it("does not render menu list item, when hiddenInLeftSidebar=true", () => {
        const params = {
            menus : [
                {
                    ...exampleMenuItem,
                    _hid: "a.hid",
                },
                {
                    ...exampleMenuItem,
                    _hid:"hidden_in_sidebar_is_false.hid", 
                    parent:"a.hid", 
                    hiddenInLeftSidebar:false
                },
                {
                    ...exampleMenuItem,
                    _hid:"hidden_in_sidebar_is_true.hid", 
                    parent:"a.hid", 
                    hiddenInLeftSidebar:true
                },
                {
                    ...exampleMenuItem,
                    _hid:"hidden_in_sidebar_is_not_set.hid", 
                    parent: "a.hid",
                }
            ],
            maxDepth: 2,
            hid : "a.hid",
        }
        act(()=>{
            render(<ListMenu menus={params.menus} hid={params.hid} maxDepth={params.maxDepth} />);
        });

        expect(screen.queryByTestId(listMenu_identifier)).toBeTruthy;
        expect(screen.queryAllByText("hidden_in_sidebar_is_false")).toBeTruthy;
        expect(screen.queryAllByText("hidden_in_sidebar_is_not_set")).toBeTruthy;
        expect(screen.queryAllByText("hidden_in_sidebar_is_true")).toBeFalsy;
        expect(screen.queryAllByTestId(listItem_identifier)).toHaveLength(2);
    });

})